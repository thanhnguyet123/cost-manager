window.DepositsPage = (() => {
  let products = [];
  let depositedSales = [];
  let filterMode = 'unpaid'; // 'unpaid' | 'paid' | 'all'

  const searchInput = document.getElementById('deposit-search');
  const statusEl = document.getElementById('deposit-status');
  const filterSwitcherEl = document.getElementById('deposits-filter-switcher');
  const containerEl = document.getElementById('deposits-view-container');

  const batchCountEl = document.getElementById('dep-batch-count');
  const totalAmountEl = document.getElementById('dep-total-amount');
  const paidDepositEl = document.getElementById('dep-paid-deposit');
  const remainingAmountEl = document.getElementById('dep-remaining-amount');

  function formatMoneyInput(value) {
    const num = Math.round(Number(value) || 0);
    if (num <= 0) return '';
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function handleMoneyInput(inputEl) {
    const digits = String(inputEl.value || '').replace(/\D/g, '');
    if (!digits) {
      inputEl.value = '';
      return;
    }
    const num = parseInt(digits, 10);
    inputEl.value = num > 0
      ? String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
      : '0';
  }

  function makeCustomerKey(name, contact, customerType) {
    const type = customerType === 'wholesale' ? 'wholesale' : 'retail';
    return `${(name || '').trim().toLowerCase()}||${(contact || '').trim().toLowerCase()}||${type}`;
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

  function getBatchStats(batchItems) {
    const grossTotal = batchItems.reduce(
      (sum, i) => sum + (Number(i.unit_selling_price) || 0) * (Number(i.quantity_sold) || 0),
      0
    );
    const qty = batchItems.reduce((sum, i) => sum + (Number(i.quantity_sold) || 0), 0);
    const deposit = Math.max(0, ...batchItems.map((i) => Number(i.deposit_amount) || 0));
    const discount = Math.max(0, ...batchItems.map((i) => Number(i.discount_amount) || 0));
    const netTotal = Math.max(0, grossTotal - discount);
    const remaining = Math.max(0, netTotal - deposit);
    const isPaid = batchItems.every((i) => i.is_paid === true);
    return { grossTotal, qty, deposit, discount, netTotal, remaining, isPaid };
  }

  function getDisplayCost(sale) {
    const snap = Number(sale.unit_cost_snapshot) || 0;
    if (snap > 0) return snap;
    const prod = products.find((p) => p.id === sale.product_id);
    return prod ? (prod.currentCost || 0) : 0;
  }

  async function load() {
    if (!containerEl) return;

    const [matRes, prodRes, saleRes] = await Promise.all([
      db.from('material_costs').select('id, unit_cost'),
      db.from('products').select('id, name, product_materials(material_id, quantity)'),
      db.from('sales')
        .select('*, products(name)')
        .gt('deposit_amount', 0)
        .order('sold_at', { ascending: false })
        .order('id', { ascending: false })
    ]);

    if (matRes.error || prodRes.error || saleRes.error) {
      const msg = matRes.error?.message || prodRes.error?.message || saleRes.error?.message;
      containerEl.innerHTML = `<div class="card empty-cell">Lỗi tải dữ liệu đã cọc: ${App.escapeHtml(msg)}</div>`;
      return;
    }

    const matPriceMap = {};
    (matRes.data || []).forEach((m) => { matPriceMap[m.id] = Number(m.unit_cost) || 0; });

    products = (prodRes.data || []).map((p) => {
      const currentCost = (p.product_materials || []).reduce(
        (sum, pm) => sum + (matPriceMap[pm.material_id] || 0) * (Number(pm.quantity) || 0),
        0
      );
      return { ...p, currentCost };
    });

    depositedSales = saleRes.data || [];
    render();
  }

  function getFilteredSales() {
    const keyword = (searchInput?.value || '').trim().toLowerCase();

    return depositedSales.filter((s) => {
      const isPaid = s.is_paid === true;
      if (filterMode === 'unpaid' && isPaid) return false;
      if (filterMode === 'paid' && !isPaid) return false;
      if (!keyword) return true;

      const prodName = (s.products?.name || '').toLowerCase();
      const custName = (s.customer_name || '').toLowerCase();
      const custContact = (s.customer_contact || '').toLowerCase();
      const note = (s.note || '').toLowerCase();
      const date = (s.sold_at || '').toLowerCase();
      const dateVN = formatDateVN(s.sold_at).toLowerCase();
      return (
        prodName.includes(keyword) ||
        custName.includes(keyword) ||
        custContact.includes(keyword) ||
        note.includes(keyword) ||
        date.includes(keyword) ||
        dateVN.includes(keyword)
      );
    });
  }

  function render() {
    if (!containerEl) return;

    const filtered = getFilteredSales();
    if (statusEl && searchInput) {
      statusEl.textContent = searchInput.value.trim()
        ? `Hiển thị ${filtered.length}/${depositedSales.length} dòng`
        : '';
    }

    const customerMap = new Map();
    filtered.forEach((s) => {
      const rawName = (s.customer_name || '').trim();
      const rawContact = (s.customer_contact || '').trim();
      const key = makeCustomerKey(rawName, rawContact, s.customer_type);

      if (!customerMap.has(key)) {
        customerMap.set(key, {
          key,
          name: rawName || 'Khách lẻ (không tên)',
          rawContact,
          customerType: s.customer_type === 'wholesale' ? 'wholesale' : 'retail',
          items: [],
          productIds: new Set(),
          totalQty: 0
        });
      }

      const group = customerMap.get(key);
      group.items.push(s);
      if (s.product_id) group.productIds.add(s.product_id);
      group.totalQty += Number(s.quantity_sold) || 0;
    });

    const groups = Array.from(customerMap.values());

    let totalBatches = 0;
    let grandNetTotal = 0;
    let grandDepositTotal = 0;
    let grandRemaining = 0;

    groups.forEach((g) => {
      const uniqueDates = [...new Set(g.items.map((i) => i.sold_at))];
      uniqueDates.forEach((dateStr) => {
        totalBatches += 1;
        const batchItems = g.items.filter((i) => i.sold_at === dateStr);
        const st = getBatchStats(batchItems);

        grandNetTotal += st.netTotal;
        grandDepositTotal += st.deposit;
        if (!st.isPaid) {
          grandRemaining += st.remaining;
        }
      });
    });

    if (batchCountEl) batchCountEl.textContent = App.formatNumber(totalBatches);
    if (totalAmountEl) totalAmountEl.textContent = App.formatVND(grandNetTotal);
    if (paidDepositEl) paidDepositEl.textContent = App.formatVND(grandDepositTotal);
    if (remainingAmountEl) remainingAmountEl.textContent = App.formatVND(grandRemaining);

    if (groups.length === 0) {
      containerEl.innerHTML = '<div class="card empty-cell">Chưa có khách hàng nào đã cọc trong mục này.</div>';
      return;
    }

    containerEl.innerHTML = groups.map((g) => {
      const uniqueDatesAsc = [...new Set(g.items.map((i) => i.sold_at))].sort();
      const batchNumberMap = {};
      uniqueDatesAsc.forEach((d, idx) => { batchNumberMap[d] = idx + 1; });
      const datesDesc = [...uniqueDatesAsc].reverse();
      const encodedKey = encodeURIComponent(g.key);
      const spCount = g.productIds.size || g.items.length;
      const typeBadgeHtml = g.customerType === 'wholesale'
        ? '<span class="badge badge-wholesale">Khách sỉ</span>'
        : '<span class="badge badge-retail">Khách lẻ</span>';

      let customerNetTotal = 0;

      const batchesHtml = datesDesc.map((dateStr) => {
        const batchItems = g.items.filter((i) => i.sold_at === dateStr);
        const st = getBatchStats(batchItems);
        customerNetTotal += st.netTotal;
        const batchIdsCsv = batchItems.map((i) => i.id).join(',');

        const rowsHtml = batchItems.map((s) => {
          const lineTotal = (Number(s.unit_selling_price) || 0) * (Number(s.quantity_sold) || 0);
          const prodName = s.products ? s.products.name : '(Đã xóa)';
          const displayCost = getDisplayCost(s);

          return `
            <tr class="clickable-row" onclick="SalesPage.openCustomerModal('${encodedKey}')" title="Bấm để mở tab chỉnh sửa">
              <td><strong>${App.escapeHtml(prodName)}</strong></td>
              <td class="num col-qty">${App.formatNumber(s.quantity_sold)}</td>
              <td class="num col-price">${App.formatVND(s.unit_selling_price)}</td>
              <td class="num col-price muted">${App.formatVND(displayCost)}</td>
              <td class="num col-total">${App.formatVND(lineTotal)}</td>
              <td class="muted">${App.escapeHtml(s.note || '')}</td>
            </tr>
          `;
        }).join('');

        return `
          <div class="batch-subbar">
            <span><strong>Đợt ${batchNumberMap[dateStr]}</strong> — Ngày ${formatDateVN(dateStr)} (${batchItems.length} SP, SL ${App.formatNumber(st.qty)})</span>
            <div class="batch-payment-bar">
              <div class="deposit-wrap">
                <span class="muted">Giảm:</span>
                <input type="text" inputmode="numeric" class="deposit-input num" value="${formatMoneyInput(st.discount)}" placeholder="0"
                  oninput="DepositsPage.handleMoneyInput(this)"
                  onkeydown="if(event.key==='Enter')this.blur()"
                  onchange="SalesPage.saveBatchDiscount('${batchIdsCsv}', this)">
              </div>
              <div class="deposit-wrap">
                <span class="muted">Đã cọc:</span>
                <input type="text" inputmode="numeric" class="deposit-input num" value="${formatMoneyInput(st.deposit)}" placeholder="0"
                  oninput="DepositsPage.handleMoneyInput(this)"
                  onkeydown="if(event.key==='Enter')this.blur()"
                  onchange="SalesPage.saveBatchDeposit('${batchIdsCsv}', this)">
              </div>
              ${!st.isPaid ? `<span class="remaining-text num">Còn: ${App.formatVND(st.remaining)}</span>` : ''}
              <label class="paid-toggle ${st.isPaid ? 'is-paid' : ''}">
                <input type="checkbox" ${st.isPaid ? 'checked' : ''} onchange="SalesPage.toggleBatchPaid('${batchIdsCsv}', this.checked)">
                ${st.isPaid ? 'Đã thanh toán' : 'Chưa thanh toán'}
              </label>
              <strong class="num">
                Tổng đợt:
                ${st.discount > 0 ? `<span class="muted" style="text-decoration:line-through; font-weight:400; margin-right:4px;">${App.formatVND(st.grossTotal)}</span>` : ''}
                ${App.formatVND(st.netTotal)}
              </strong>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th class="num col-qty">SL</th>
                  <th class="num col-price">Giá bán</th>
                  <th class="num col-price">Giá Cost</th>
                  <th class="num col-total">Thành tiền</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      }).join('');

      return `
        <div class="group-card">
          <div class="group-header clickable-row" onclick="SalesPage.openCustomerModal('${encodedKey}')" title="Bấm vào tên khách để mở tab chỉnh sửa">
            <div class="group-title-wrap">
              <span class="group-title clickable-name">${App.escapeHtml(g.name)}</span>
              ${typeBadgeHtml}
              ${g.rawContact ? `<span class="badge">${App.escapeHtml(g.rawContact)}</span>` : ''}
              <span class="badge">${uniqueDatesAsc.length} đợt · ${spCount} SP, SL ${App.formatNumber(g.totalQty)}</span>
            </div>
            <div class="group-total num accent-text">Tổng khách: ${App.formatVND(customerNetTotal)}</div>
          </div>
          ${batchesHtml}
        </div>
      `;
    }).join('');
  }

  if (filterSwitcherEl) {
    filterSwitcherEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-btn');
      if (!btn) return;
      filterMode = btn.dataset.filter;
      filterSwitcherEl.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  }

  if (searchInput) searchInput.addEventListener('input', render);

  return { load, handleMoneyInput };
})();