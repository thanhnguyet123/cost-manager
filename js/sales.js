window.SalesPage = (() => {
  let products = [];
  let sales = [];
  let viewMode = 'customer'; // 'customer' | 'batch'
  let activeCustomerKey = null;

  const form = document.getElementById('add-sale-form');
  const customerNameInput = document.getElementById('sale-customer-name');
  const customerContactInput = document.getElementById('sale-customer-contact');
  const customerDatalistEl = document.getElementById('sales-customers-datalist');
  const customerTypeEl = document.getElementById('sale-customer-type');
  const dateInput = document.getElementById('sale-date');
  const noteInput = document.getElementById('sale-note');
  const saleItemRowsEl = document.getElementById('sale-item-rows');
  const addSaleItemBtn = document.getElementById('add-sale-item-btn');
  const saleLiveTotalEl = document.getElementById('sale-live-total');
  const saleSubmitBtn = document.getElementById('sale-submit-btn');

  const searchInput = document.getElementById('sale-search');
  const statusEl = document.getElementById('sale-status');
  const containerEl = document.getElementById('sales-view-container');
  const viewSwitcherEl = document.getElementById('sales-view-switcher');

  const modal = document.getElementById('customer-detail-modal');
  const modalTitleEl = document.getElementById('cust-modal-title');
  const modalSummaryEl = document.getElementById('cust-modal-summary');
  const renameForm = document.getElementById('cust-rename-form');
  const editNameEl = document.getElementById('cust-edit-name');
  const editContactEl = document.getElementById('cust-edit-contact');
  const editTypeEl = document.getElementById('cust-edit-type');

  const quickAddForm = document.getElementById('cust-quick-add-form');
  const qaProductEl = document.getElementById('qa-product');
  const qaQtyEl = document.getElementById('qa-qty');
  const qaDateEl = document.getElementById('qa-date');
  const qaNoteEl = document.getElementById('qa-note');
  const modalBatchesEl = document.getElementById('cust-modal-batches');

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function syncCurrentDateInputs() {
    const today = getTodayISO();
    if (dateInput) dateInput.value = today;
    if (qaDateEl) qaDateEl.value = today;
  }

  syncCurrentDateInputs();

  function formatMoneyInput(value) {
    const num = Math.round(Number(value) || 0);
    if (num <= 0) return '';
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function parseMoneyInput(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    return digits ? parseInt(digits, 10) : 0;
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

  if (customerNameInput) {
    customerNameInput.addEventListener('change', () => {
      const val = customerNameInput.value.trim();
      if (val.includes(' — ')) {
        const [namePart, contactPart] = val.split(' — ');
        customerNameInput.value = namePart.trim();
        if (customerContactInput) customerContactInput.value = (contactPart || '').trim();
      }
    });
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

  function getProductById(productId) {
    return products.find((item) => item.id === productId) || null;
  }

  function getUnitPrice(productId, customerType) {
    const p = getProductById(productId);
    if (!p) return 0;
    return customerType === 'wholesale'
      ? Number(p.wholesale_price) || 0
      : Number(p.selling_price) || 0;
  }

  function getDisplayCost(sale) {
    const snap = Number(sale.unit_cost_snapshot) || 0;
    if (snap > 0) return snap;
    const prod = getProductById(sale.product_id);
    return prod ? (prod.currentCost || 0) : 0;
  }

  function getProductOptionsHtml(selectedId = '') {
    const opts = ['<option value="">-- Chọn sản phẩm --</option>'];
    products.forEach((p) => {
      opts.push(`<option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${App.escapeHtml(p.name)}</option>`);
    });
    return opts.join('');
  }

  function addSaleItemRow(productId = '', qty = '') {
    if (!saleItemRowsEl) return;
    const row = document.createElement('div');
    row.className = 'sale-item-row';
    row.innerHTML = `
      <select class="sale-row-product" required>${getProductOptionsHtml(productId)}</select>
      <input type="number" class="sale-row-qty num" min="1" step="1" value="${qty}" placeholder="SL" required>
      <span class="sale-row-price num muted" title="Giá bán">0 đ</span>
      <span class="sale-row-cost num muted" title="Giá Cost">Cost: 0 đ</span>
      <strong class="sale-row-total num">0 đ</strong>
      <button type="button" class="btn btn-danger btn-sm remove-sale-row-btn" title="Xóa dòng">X</button>
    `;

    row.querySelector('.sale-row-product').addEventListener('change', updateSaleFormTotals);
    row.querySelector('.sale-row-qty').addEventListener('input', updateSaleFormTotals);
    row.querySelector('.remove-sale-row-btn').addEventListener('click', () => {
      row.remove();
      if (saleItemRowsEl.children.length === 0) addSaleItemRow();
      updateSaleFormTotals();
    });

    saleItemRowsEl.appendChild(row);
    updateSaleFormTotals();
  }

  function updateSaleFormTotals() {
    if (!saleItemRowsEl || !saleLiveTotalEl || !customerTypeEl) return;
    const custType = customerTypeEl.value;
    let grandTotal = 0;

    saleItemRowsEl.querySelectorAll('.sale-item-row').forEach((row) => {
      const prodId = row.querySelector('.sale-row-product').value;
      const qty = Number(row.querySelector('.sale-row-qty').value) || 0;
      const prod = getProductById(prodId);
      const price = prod ? getUnitPrice(prodId, custType) : 0;
      const cost = prod ? (prod.currentCost || 0) : 0;
      const lineTotal = price * qty;
      grandTotal += lineTotal;

      row.querySelector('.sale-row-price').textContent = App.formatVND(price);
      row.querySelector('.sale-row-cost').textContent = `Cost: ${App.formatVND(cost)}`;
      row.querySelector('.sale-row-total').textContent = App.formatVND(lineTotal);
    });

    saleLiveTotalEl.textContent = App.formatVND(grandTotal);
  }

  if (customerTypeEl) customerTypeEl.addEventListener('change', updateSaleFormTotals);
  if (addSaleItemBtn) addSaleItemBtn.addEventListener('click', () => addSaleItemRow());

  async function refreshSiblingViews() {
    const depTab = document.getElementById('tab-deposits');
    if (depTab && !depTab.classList.contains('hidden') && window.DepositsPage) {
      await window.DepositsPage.load();
    }
    const revTab = document.getElementById('tab-revenue');
    if (revTab && !revTab.classList.contains('hidden') && window.RevenuePage) {
      await window.RevenuePage.load();
    }
  }

  async function load() {
    syncCurrentDateInputs();

    const [matRes, prodRes, saleRes] = await Promise.all([
      db.from('material_costs').select('id, unit_cost'),
      db.from('products')
        .select('id, name, selling_price, wholesale_price, product_materials(material_id, quantity)')
        .order('name', { ascending: true }),
      db.from('sales')
        .select('*, products(name)')
        .order('sold_at', { ascending: false })
        .order('id', { ascending: false })
    ]);

    if (matRes.error || prodRes.error || saleRes.error) {
      const msg = matRes.error?.message || prodRes.error?.message || saleRes.error?.message;
      App.toast('Lỗi tải dữ liệu bán hàng: ' + msg);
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

    sales = saleRes.data || [];
    if (qaProductEl) qaProductEl.innerHTML = getProductOptionsHtml(qaProductEl.value);
    renderCustomerDatalist();

    if (saleItemRowsEl) {
      if (saleItemRowsEl.children.length === 0) {
        addSaleItemRow();
      } else {
        saleItemRowsEl.querySelectorAll('.sale-row-product').forEach((sel) => {
          const cur = sel.value;
          sel.innerHTML = getProductOptionsHtml(cur);
        });
        updateSaleFormTotals();
      }
    }

    render();

    if (activeCustomerKey && modal && !modal.classList.contains('hidden')) {
      renderCustomerModal();
    }
  }

  function renderCustomerDatalist() {
    if (!customerDatalistEl) return;
    const seen = new Set();
    const options = [];

    sales.forEach((s) => {
      const name = (s.customer_name || '').trim();
      const contact = (s.customer_contact || '').trim();
      if (!name) return;
      const label = contact ? `${name} — ${contact}` : name;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        options.push(label);
      }
    });

    options.sort((a, b) => a.localeCompare(b, 'vi'));
    customerDatalistEl.innerHTML = options
      .map((label) => `<option value="${App.escapeHtml(label)}"></option>`)
      .join('');
  }

  // Giữ TẤT CẢ khách hàng (cả đã cọc và chưa cọc) ở trang Bán hàng
  function getFilteredSales() {
    const keyword = (searchInput?.value || '').trim().toLowerCase();
    if (!keyword) return sales;

    return sales.filter((s) => {
      const prodName = (s.products?.name || '').toLowerCase();
      const custName = (s.customer_name || '').toLowerCase();
      const custContact = (s.customer_contact || '').toLowerCase();
      const custType = s.customer_type === 'wholesale' ? 'khách sỉ' : 'khách lẻ';
      const note = (s.note || '').toLowerCase();
      const date = (s.sold_at || '').toLowerCase();
      const dateVN = formatDateVN(s.sold_at).toLowerCase();
      return (
        prodName.includes(keyword) ||
        custName.includes(keyword) ||
        custContact.includes(keyword) ||
        custType.includes(keyword) ||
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
        ? `Hiển thị ${filtered.length}/${sales.length} đơn`
        : '';
    }

    if (filtered.length === 0) {
      containerEl.innerHTML = '<div class="card empty-cell">Chưa có đơn bán hàng nào.</div>';
      return;
    }

    if (viewMode === 'batch') {
      renderByBatch(filtered);
    } else {
      renderByCustomer(filtered);
    }
  }

  function renderByCustomer(list) {
    const customerMap = new Map();

    list.forEach((s) => {
      const rawName = (s.customer_name || '').trim();
      const rawContact = (s.customer_contact || '').trim();
      const key = makeCustomerKey(rawName, rawContact, s.customer_type);

      if (!customerMap.has(key)) {
        customerMap.set(key, {
          key,
          name: rawName || 'Khách lẻ (không tên)',
          rawName,
          rawContact,
          customerType: s.customer_type === 'wholesale' ? 'wholesale' : 'retail',
          items: [],
          productIds: new Set(),
          totalMoney: 0,
          totalQty: 0
        });
      }

      const group = customerMap.get(key);
      group.items.push(s);
      if (s.product_id) group.productIds.add(s.product_id);
      group.totalQty += Number(s.quantity_sold) || 0;
    });

    const groups = Array.from(customerMap.values());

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
                  oninput="SalesPage.handleMoneyInput(this)"
                  onkeydown="if(event.key==='Enter')this.blur()"
                  onchange="SalesPage.saveBatchDiscount('${batchIdsCsv}', this)">
              </div>
              <div class="deposit-wrap">
                <span class="muted">Cọc:</span>
                <input type="text" inputmode="numeric" class="deposit-input num" value="${formatMoneyInput(st.deposit)}" placeholder="0"
                  oninput="SalesPage.handleMoneyInput(this)"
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
          <div class="group-header clickable-row" onclick="SalesPage.openCustomerModal('${encodedKey}')" title="Bấm vào tên khách để mở tab chỉnh sửa & thêm sản phẩm">
            <div class="group-title-wrap">
              <span class="group-title clickable-name">${App.escapeHtml(g.name)}</span>
              ${typeBadgeHtml}
              ${g.rawContact ? `<span class="badge">${App.escapeHtml(g.rawContact)}</span>` : ''}
              <span class="badge">${uniqueDatesAsc.length} đợt · ${spCount} SP, SL ${App.formatNumber(g.totalQty)}</span>
            </div>
            <div class="group-total num accent-text">Tổng tiền: ${App.formatVND(customerNetTotal)}</div>
          </div>
          ${batchesHtml}
        </div>
      `;
    }).join('');
  }

  function renderByBatch(list) {
    const uniqueDatesAsc = [...new Set(list.map((i) => i.sold_at))].sort();
    const batchNumberMap = {};
    uniqueDatesAsc.forEach((d, idx) => { batchNumberMap[d] = idx + 1; });
    const datesDesc = [...uniqueDatesAsc].reverse();

    containerEl.innerHTML = datesDesc.map((dateStr) => {
      const batchItems = list.filter((i) => i.sold_at === dateStr);
      const batchQty = batchItems.reduce((sum, i) => sum + (Number(i.quantity_sold) || 0), 0);

      // Tính tổng tiền đợt sau khi trừ giảm giá của từng khách trong ngày
      const custBatchMap = new Map();
      batchItems.forEach((i) => {
        const cKey = makeCustomerKey(i.customer_name, i.customer_contact, i.customer_type);
        if (!custBatchMap.has(cKey)) custBatchMap.set(cKey, []);
        custBatchMap.get(cKey).push(i);
      });
      let batchNetTotal = 0;
      let batchDiscountTotal = 0;
      custBatchMap.forEach((items) => {
        const st = getBatchStats(items);
        batchNetTotal += st.netTotal;
        batchDiscountTotal += Math.min(st.grossTotal, st.discount);
      });

      const rowsHtml = batchItems.map((s) => {
        const lineTotal = (Number(s.unit_selling_price) || 0) * (Number(s.quantity_sold) || 0);
        const prodName = s.products ? s.products.name : '(Đã xóa)';
        const typeBadge = s.customer_type === 'wholesale'
          ? '<span class="badge badge-wholesale" style="margin-left:6px;">Sỉ</span>'
          : '<span class="badge badge-retail" style="margin-left:6px;">Lẻ</span>';
        const depositBadge = (Number(s.deposit_amount) || 0) > 0
          ? '<span class="badge" style="margin-left:6px;">Đã cọc</span>'
          : '';
        const paidBadge = s.is_paid
          ? '<span class="badge" style="margin-left:6px; background:#dcfce7; color:#166534; border-color:#86efac;">Đã TT</span>'
          : '';
        const displayCost = getDisplayCost(s);
        const encodedKey = encodeURIComponent(makeCustomerKey(s.customer_name, s.customer_contact, s.customer_type));
        const custHtml = `<div><strong class="clickable-name">${App.escapeHtml(s.customer_name || 'Khách lẻ')}</strong>${typeBadge}${depositBadge}${paidBadge}</div>` +
          (s.customer_contact ? `<div class="muted" style="font-size:12px;">${App.escapeHtml(s.customer_contact)}</div>` : '');

        return `
          <tr class="clickable-row" onclick="SalesPage.openCustomerModal('${encodedKey}')" title="Bấm để mở tab khách hàng">
            <td>${custHtml}</td>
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
        <div class="group-card">
          <div class="group-header">
            <div class="group-title-wrap">
              <span class="group-title">Đợt ${batchNumberMap[dateStr]} — ${formatDateVN(dateStr)}</span>
              <span class="badge">${batchItems.length} SP, SL ${App.formatNumber(batchQty)}</span>
              ${batchDiscountTotal > 0 ? `<span class="badge">Giảm: -${App.formatVND(batchDiscountTotal)}</span>` : ''}
            </div>
            <div class="group-total num accent-text">Tổng đợt: ${App.formatVND(batchNetTotal)}</div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Khách hàng</th>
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
        </div>
      `;
    }).join('');
  }

  async function openCustomerModal(encodedKey) {
    if (!modal) return;
    if (sales.length === 0) await load();
    activeCustomerKey = decodeURIComponent(encodedKey);
    renderCustomerModal();
    modal.classList.remove('hidden');
  }

  function closeCustomerModal() {
    if (!modal) return;
    activeCustomerKey = null;
    modal.classList.add('hidden');
  }

  function getActiveCustomerSales() {
    if (!activeCustomerKey) return [];
    return sales.filter((s) => makeCustomerKey(s.customer_name, s.customer_contact, s.customer_type) === activeCustomerKey);
  }

  function renderCustomerModal() {
    if (!modalBatchesEl) return;
    const custSales = getActiveCustomerSales();
    if (custSales.length === 0) {
      closeCustomerModal();
      return;
    }

    const sample = custSales[0];
    const rawName = (sample.customer_name || '').trim();
    const rawContact = (sample.customer_contact || '').trim();
    const custType = sample.customer_type === 'wholesale' ? 'wholesale' : 'retail';
    const totalQty = custSales.reduce((sum, s) => sum + (Number(s.quantity_sold) || 0), 0);
    const uniqueSp = new Set(custSales.map((s) => s.product_id)).size;

    const uniqueDatesAsc = [...new Set(custSales.map((i) => i.sold_at))].sort();
    const batchNumberMap = {};
    uniqueDatesAsc.forEach((d, idx) => { batchNumberMap[d] = idx + 1; });
    const datesDesc = [...uniqueDatesAsc].reverse();

    let totalNetMoney = 0;

    modalBatchesEl.innerHTML = datesDesc.map((dateStr) => {
      const batchItems = custSales.filter((i) => i.sold_at === dateStr);
      const st = getBatchStats(batchItems);
      totalNetMoney += st.netTotal;

      const rowsHtml = batchItems.map((s) => {
        const displayCost = getDisplayCost(s);
        const prodOpts = products.map((p) =>
          `<option value="${p.id}" ${p.id === s.product_id ? 'selected' : ''}>${App.escapeHtml(p.name)}</option>`
        ).join('');

        return `
          <tr data-modal-row-id="${s.id}">
            <td>
              <select class="table-input m-product" onchange="SalesPage.onModalRowProductChange('${s.id}')">${prodOpts}</select>
            </td>
            <td style="width:76px;">
              <input type="number" min="1" step="1" class="table-input num m-qty" value="${s.quantity_sold}" oninput="SalesPage.updateModalRowTotal('${s.id}')">
            </td>
            <td style="width:110px;">
              <input type="number" min="0" step="1000" class="table-input num m-price" value="${s.unit_selling_price}" oninput="SalesPage.updateModalRowTotal('${s.id}')">
            </td>
            <td style="width:100px;">
              <input type="number" min="0" step="any" class="table-input num m-cost" value="${displayCost}">
            </td>
            <td class="num col-total m-total" style="width:110px;">
              ${App.formatVND((Number(s.unit_selling_price) || 0) * (Number(s.quantity_sold) || 0))}
            </td>
            <td>
              <input type="text" class="table-input m-note" value="${App.escapeHtml(s.note || '')}" placeholder="Ghi chú...">
            </td>
            <td style="width:110px;">
              <div class="modal-row-actions">
                <button type="button" class="btn btn-primary btn-sm" onclick="SalesPage.saveModalRow('${s.id}')">Lưu</button>
                <button type="button" class="btn btn-danger btn-sm" onclick="SalesPage.remove('${s.id}')" title="Xóa dòng">X</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <div class="group-card">
          <div class="batch-subbar">
            <span><strong>Đợt ${batchNumberMap[dateStr]}</strong> — Ngày ${formatDateVN(dateStr)} ${st.discount > 0 ? `(Giảm: -${App.formatVND(st.discount)})` : ''}</span>
            <div style="display:flex; align-items:center; gap:10px;">
              <strong class="num">Tổng đợt: ${App.formatVND(st.netTotal)}</strong>
              <button type="button" class="btn btn-ghost btn-sm" onclick="SalesPage.fillQuickAddDate('${dateStr}')">+ Thêm vào đợt này</button>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table modal-edit-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th class="num">SL</th>
                  <th class="num">Giá bán</th>
                  <th class="num">Giá Cost</th>
                  <th class="num">Thành tiền</th>
                  <th>Ghi chú</th>
                  <th class="col-actions"></th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');

    if (modalTitleEl) modalTitleEl.textContent = rawName || 'Khách lẻ (không tên)';
    if (modalSummaryEl) modalSummaryEl.textContent = `${uniqueSp} SP, SL ${App.formatNumber(totalQty)} · Tổng tiền sau giảm: ${App.formatVND(totalNetMoney)}`;
    if (editNameEl) editNameEl.value = rawName;
    if (editContactEl) editContactEl.value = rawContact;
    if (editTypeEl) editTypeEl.value = custType;
  }

  function fillQuickAddDate(dateStr) {
    if (!qaDateEl || !qaProductEl) return;
    qaDateEl.value = dateStr;
    qaProductEl.focus();
    App.toast(`Đã chọn sẵn ngày ${formatDateVN(dateStr)} — chọn SP rồi bấm + Thêm`);
  }

  function onModalRowProductChange(saleId) {
    if (!modalBatchesEl) return;
    const row = modalBatchesEl.querySelector(`tr[data-modal-row-id="${saleId}"]`);
    if (!row) return;
    const prodId = row.querySelector('.m-product').value;
    const prod = getProductById(prodId);
    if (!prod) return;
    row.querySelector('.m-price').value = getUnitPrice(prodId, editTypeEl?.value || 'retail');
    row.querySelector('.m-cost').value = prod.currentCost || 0;
    updateModalRowTotal(saleId);
  }

  function updateModalRowTotal(saleId) {
    if (!modalBatchesEl) return;
    const row = modalBatchesEl.querySelector(`tr[data-modal-row-id="${saleId}"]`);
    if (!row) return;
    const qty = Number(row.querySelector('.m-qty').value) || 0;
    const price = Number(row.querySelector('.m-price').value) || 0;
    row.querySelector('.m-total').textContent = App.formatVND(qty * price);
  }

  async function saveModalRow(saleId) {
    if (!modalBatchesEl) return;
    const row = modalBatchesEl.querySelector(`tr[data-modal-row-id="${saleId}"]`);
    if (!row) return;

    const payload = {
      product_id: row.querySelector('.m-product').value,
      quantity_sold: parseInt(row.querySelector('.m-qty').value, 10) || 1,
      unit_selling_price: Number(row.querySelector('.m-price').value) || 0,
      unit_cost_snapshot: Number(row.querySelector('.m-cost').value) || 0,
      note: row.querySelector('.m-note').value.trim()
    };

    const { error } = await db.from('sales').update(payload).eq('id', saleId);
    if (error) {
      alert('Lỗi cập nhật đơn hàng: ' + error.message);
      return;
    }

    App.toast('Đã lưu thay đổi');
    await load();
    await refreshSiblingViews();
  }

  async function toggleBatchPaid(idsCsv, isPaid) {
    const ids = idsCsv.split(',').filter(Boolean);
    if (!ids.length) return;

    const paidDate = isPaid ? getTodayISO() : null;

    const { error } = await db
      .from('sales')
      .update({
        is_paid: isPaid,
        completed_at: paidDate
      })
      .in('id', ids);

    if (error) {
      alert('Lỗi cập nhật trạng thái thanh toán: ' + error.message);
      return;
    }

    App.toast(
      isPaid
        ? `Đã đánh dấu Đã thanh toán ngày ${formatDateVN(paidDate)} (đã cộng vào Doanh thu)`
        : 'Đã chuyển về Chưa thanh toán'
    );
    await load();
    await refreshSiblingViews();
  }

  async function saveBatchDeposit(idsCsv, inputEl) {
    const ids = idsCsv.split(',').filter(Boolean);
    if (!ids.length) return;

    const depositAmount = parseMoneyInput(inputEl.value);
    const { error } = await db
      .from('sales')
      .update({ deposit_amount: depositAmount })
      .in('id', ids);

    if (error) {
      alert('Lỗi lưu tiền cọc: ' + error.message);
      return;
    }

    App.toast(
      depositAmount > 0
        ? `Đã lưu cọc ${App.formatVND(depositAmount)} (đã hiển thị thêm ở mục Đã cọc)`
        : 'Đã xóa tiền cọc'
    );
    await load();
    await refreshSiblingViews();
  }

  async function saveBatchDiscount(idsCsv, inputEl) {
    const ids = idsCsv.split(',').filter(Boolean);
    if (!ids.length) return;

    const discountAmount = parseMoneyInput(inputEl.value);
    const { error } = await db
      .from('sales')
      .update({ discount_amount: discountAmount })
      .in('id', ids);

    if (error) {
      alert('Lỗi lưu giảm giá: ' + error.message);
      return;
    }

    App.toast(
      discountAmount > 0
        ? `Đã áp dụng giảm giá: ${App.formatVND(discountAmount)}`
        : 'Đã xóa giảm giá'
    );
    await load();
    await refreshSiblingViews();
  }

  if (renameForm) {
    renameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const custSales = getActiveCustomerSales();
      if (!custSales.length) return;

      const newName = (editNameEl?.value || '').trim();
      const newContact = (editContactEl?.value || '').trim();
      const newType = editTypeEl?.value || 'retail';
      const ids = custSales.map((s) => s.id);

      const { error } = await db
        .from('sales')
        .update({
          customer_name: newName,
          customer_contact: newContact,
          customer_type: newType
        })
        .in('id', ids);

      if (error) {
        alert('Lỗi cập nhật thông tin khách: ' + error.message);
        return;
      }

      activeCustomerKey = makeCustomerKey(newName, newContact, newType);
      App.toast('Đã cập nhật thông tin khách hàng');
      await load();
      await refreshSiblingViews();
    });
  }

  if (quickAddForm) {
    quickAddForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const product_id = qaProductEl?.value;
      const product = getProductById(product_id);
      if (!product) {
        App.toast('Vui lòng chọn sản phẩm');
        return;
      }

      const customer_name = (editNameEl?.value || '').trim();
      const customer_contact = (editContactEl?.value || '').trim();
      const customer_type = editTypeEl?.value || 'retail';
      const soldDate = qaDateEl?.value || getTodayISO();

      const existingBatchItems = getActiveCustomerSales().filter((s) => s.sold_at === soldDate);
      const batchDeposit = existingBatchItems.length ? Math.max(0, ...existingBatchItems.map((s) => Number(s.deposit_amount) || 0)) : 0;
      const batchDiscount = existingBatchItems.length ? Math.max(0, ...existingBatchItems.map((s) => Number(s.discount_amount) || 0)) : 0;

      const payload = {
        product_id,
        customer_name,
        customer_contact,
        customer_type,
        quantity_sold: parseInt(qaQtyEl?.value, 10) || 1,
        unit_selling_price: getUnitPrice(product_id, customer_type),
        unit_cost_snapshot: product.currentCost || 0,
        sold_at: soldDate,
        note: (qaNoteEl?.value || '').trim(),
        is_paid: false,
        deposit_amount: batchDeposit,
        discount_amount: batchDiscount
      };

      const { error } = await db.from('sales').insert([payload]);
      if (error) {
        alert('Không thêm được sản phẩm: ' + error.message);
        return;
      }

      if (qaQtyEl) qaQtyEl.value = '';
      if (qaNoteEl) qaNoteEl.value = '';
      App.toast(`Đã thêm ${payload.quantity_sold} ${product.name}`);
      await load();
      await refreshSiblingViews();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!saleItemRowsEl || !saleSubmitBtn) return;

      const customer_name = (customerNameInput?.value || '').trim();
      const customer_contact = (customerContactInput?.value || '').trim();
      const customer_type = customerTypeEl?.value || 'retail';
      const sold_at = dateInput?.value || getTodayISO();
      const note = (noteInput?.value || '').trim();

      const payloads = [];
      saleItemRowsEl.querySelectorAll('.sale-item-row').forEach((row) => {
        const product_id = row.querySelector('.sale-row-product').value;
        const quantity_sold = parseInt(row.querySelector('.sale-row-qty').value, 10) || 0;
        const product = getProductById(product_id);
        if (product && quantity_sold > 0) {
          payloads.push({
            product_id,
            customer_name,
            customer_contact,
            customer_type,
            quantity_sold,
            unit_selling_price: getUnitPrice(product_id, customer_type),
            unit_cost_snapshot: product.currentCost || 0,
            sold_at,
            note,
            is_paid: false,
            deposit_amount: 0,
            discount_amount: 0
          });
        }
      });

      if (payloads.length === 0) {
        App.toast('Vui lòng chọn ít nhất 1 sản phẩm');
        return;
      }

      saleSubmitBtn.disabled = true;
      saleSubmitBtn.textContent = 'Đang lưu...';

      const { error } = await db.from('sales').insert(payloads);
      saleSubmitBtn.disabled = false;
      saleSubmitBtn.textContent = '+ Ghi nhận';

      if (error) {
        alert('Không lưu được đơn hàng. Chi tiết lỗi: ' + error.message);
        return;
      }

      if (noteInput) noteInput.value = '';
      saleItemRowsEl.innerHTML = '';
      addSaleItemRow();
      syncCurrentDateInputs();
      App.toast(`Đã ghi nhận ${payloads.length} sản phẩm cho ${customer_name || 'Khách lẻ'}`);
      await load();
    });
  }

  async function remove(id) {
    if (!confirm('Xóa dòng bán hàng này?')) return;
    const { error } = await db.from('sales').delete().eq('id', id);
    if (error) {
      App.toast('Lỗi xóa: ' + error.message);
      return;
    }
    App.toast('Đã xóa dòng bán hàng');
    await load();
    await refreshSiblingViews();
  }

  const custDeleteBtn = document.getElementById('cust-delete-btn');
  if (custDeleteBtn) {
    custDeleteBtn.addEventListener('click', async () => {
      const custSales = getActiveCustomerSales();
      if (!custSales.length) return;

      const custName = (editNameEl?.value || '').trim() || 'Khách lẻ (không tên)';
      if (!confirm(`Xóa khách "${custName}" cùng toàn bộ ${custSales.length} dòng sản phẩm đã đặt?`)) return;

      const ids = custSales.map((s) => s.id);
      const { error } = await db.from('sales').delete().in('id', ids);
      if (error) {
        alert('Lỗi xóa khách hàng: ' + error.message);
        return;
      }

      App.toast(`Đã xóa khách "${custName}"`);
      closeCustomerModal();
      await load();
      await refreshSiblingViews();
    });
  }

  const custCloseBtn = document.getElementById('cust-modal-close');
  if (custCloseBtn) custCloseBtn.addEventListener('click', closeCustomerModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeCustomerModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeCustomerModal();
  });

  if (viewSwitcherEl) {
    viewSwitcherEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-btn');
      if (!btn) return;
      viewMode = btn.dataset.view;
      viewSwitcherEl.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  }

  if (searchInput) searchInput.addEventListener('input', render);

  return {
    load,
    handleMoneyInput,
    openCustomerModal,
    fillQuickAddDate,
    onModalRowProductChange,
    updateModalRowTotal,
    saveModalRow,
    toggleBatchPaid,
    saveBatchDeposit,
    saveBatchDiscount,
    remove
  };
})();