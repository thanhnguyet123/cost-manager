window.RevenuePage = (() => {
  let rawSales = [];
  let dateMode = 'order'; // 'order' (Ngày đặt ở trên, Ngày TT ở dưới) | 'completed' (đảo ngược)

  const containerEl = document.getElementById('revenue-by-date-container');
  const searchInput = document.getElementById('rev-search');
  const dateFilterEl = document.getElementById('rev-date-filter');
  const viewSwitcherEl = document.getElementById('revenue-view-switcher');

  const labelQtyEl = document.getElementById('rev-label-qty');
  const labelSalesEl = document.getElementById('rev-label-sales');
  const labelCostEl = document.getElementById('rev-label-cost');
  const labelProfitEl = document.getElementById('rev-label-profit');

  const totalQtyEl = document.getElementById('rev-total-qty');
  const totalSalesEl = document.getElementById('rev-total-sales');
  const totalCostEl = document.getElementById('rev-total-cost');
  const totalProfitEl = document.getElementById('rev-total-profit');

  function formatDateVN(isoDate) {
    if (!isoDate) return '—';
    const [y, m, d] = String(isoDate).split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

  function getPrimaryDate(sale) {
    if (dateMode === 'completed') {
      return sale.completed_at || sale.sold_at || '';
    }
    return sale.sold_at || '';
  }

  function getCustomerDisplay(sale) {
    const name = (sale.customer_name || '').trim() || 'Khách lẻ';
    const contact = (sale.customer_contact || '').trim();
    const type = sale.customer_type === 'wholesale' ? 'wholesale' : 'retail';
    const key = `${name.toLowerCase()}||${contact.toLowerCase()}||${type}`;
    return { key, name, contact, type };
  }

  async function load() {
    if (!containerEl) return;

    const { data, error } = await db
      .from('sales')
      .select(`
        id,
        product_id,
        quantity_sold,
        unit_selling_price,
        unit_cost_snapshot,
        discount_amount,
        sold_at,
        completed_at,
        customer_name,
        customer_contact,
        customer_type,
        is_paid,
        products ( name )
      `)
      .eq('is_paid', true)
      .order('sold_at', { ascending: false });

    if (error) {
      containerEl.innerHTML = `<div class="card empty-cell">Lỗi tải dữ liệu doanh thu: ${App.escapeHtml(error.message)}</div>`;
      return;
    }

    rawSales = (data || []).filter((s) => s.is_paid === true);
    populateDateFilter();
    render();
  }

  function populateDateFilter() {
    if (!dateFilterEl) return;
    const prevValue = dateFilterEl.value;

    const uniqueDates = [...new Set(rawSales.map(getPrimaryDate).filter(Boolean))]
      .sort((a, b) => b.localeCompare(a));

    const placeholder = dateMode === 'order'
      ? '-- Tất cả ngày đặt --'
      : '-- Tất cả ngày thanh toán --';

    dateFilterEl.innerHTML = `
      <option value="">${placeholder}</option>
      ${uniqueDates.map((d) => `<option value="${d}">${formatDateVN(d)}</option>`).join('')}
    `;

    if (prevValue && uniqueDates.includes(prevValue)) {
      dateFilterEl.value = prevValue;
    } else {
      dateFilterEl.value = '';
    }
  }

  function updateKpiLabels(selectedDate) {
    const suffix = selectedDate ? ` (${formatDateVN(selectedDate)})` : '';
    if (labelQtyEl) labelQtyEl.textContent = `Tổng số lượng đã bán${suffix}`;
    if (labelSalesEl) labelSalesEl.textContent = `Tổng doanh thu${suffix}`;
    if (labelCostEl) labelCostEl.textContent = `Tổng giá vốn (Cost)${suffix}`;
    if (labelProfitEl) labelProfitEl.textContent = `Tổng lợi nhuận${suffix}`;
  }

  function render() {
    if (!containerEl) return;

    const keyword = (searchInput?.value || '').trim().toLowerCase();
    const selectedDate = dateFilterEl?.value || '';

    updateKpiLabels(selectedDate);

    const filtered = rawSales.filter((s) => {
      const pDate = getPrimaryDate(s);
      if (selectedDate && pDate !== selectedDate) return false;
      if (!keyword) return true;

      const prodName = (s.products?.name || '').toLowerCase();
      const custName = (s.customer_name || '').toLowerCase();
      const custContact = (s.customer_contact || '').toLowerCase();
      const soldVN = formatDateVN(s.sold_at).toLowerCase();
      const compVN = formatDateVN(s.completed_at).toLowerCase();

      return (
        prodName.includes(keyword) ||
        custName.includes(keyword) ||
        custContact.includes(keyword) ||
        (s.sold_at || '').includes(keyword) ||
        (s.completed_at || '').includes(keyword) ||
        soldVN.includes(keyword) ||
        compVN.includes(keyword)
      );
    });

    // Nhóm cấp 1: Theo Ngày đặt (hoặc Ngày thanh toán nếu đổi chế độ)
    const dayMap = new Map();

    filtered.forEach((s) => {
      const dayKey = getPrimaryDate(s) || 'unknown';
      const qty = Number(s.quantity_sold) || 0;
      const sellPrice = Number(s.unit_selling_price) || 0;
      const costPrice = Number(s.unit_cost_snapshot) || 0;
      const rowDiscount = Number(s.discount_amount) || 0;

      const grossSales = qty * sellPrice;
      const costAmt = qty * costPrice;

      if (!dayMap.has(dayKey)) {
        dayMap.set(dayKey, {
          date: dayKey,
          customersMap: new Map(),
          totalQty: 0,
          totalSales: 0,
          totalCost: 0,
          totalProfit: 0,
          totalDiscount: 0
        });
      }

      const dayGroup = dayMap.get(dayKey);

      // Nhóm cấp 2: Theo từng Khách hàng trong ngày (tên khách hiện 1 lần)
      const cust = getCustomerDisplay(s);
      if (!dayGroup.customersMap.has(cust.key)) {
        dayGroup.customersMap.set(cust.key, {
          ...cust,
          orderDates: new Set(),
          completedDates: new Set(),
          batchesMap: new Map(), // Gom theo sold_at để lấy đúng 1 lần discount_amount mỗi đợt
          productsMap: new Map(),
          totalQty: 0,
          grossSales: 0,
          totalDiscount: 0,
          totalSales: 0,
          totalCost: 0,
          totalProfit: 0
        });
      }

      const custGroup = dayGroup.customersMap.get(cust.key);
      if (s.sold_at) custGroup.orderDates.add(s.sold_at);
      if (s.completed_at) custGroup.completedDates.add(s.completed_at);

      custGroup.totalQty += qty;
      custGroup.grossSales += grossSales;
      custGroup.totalCost += costAmt;

      // Ghi nhận tiền giảm giá theo từng đợt (sold_at) để không bị trừ lặp trên nhiều dòng SP
      const batchKey = s.sold_at || 'unknown';
      if (!custGroup.batchesMap.has(batchKey)) {
        custGroup.batchesMap.set(batchKey, { grossSales: 0, discount: 0 });
      }
      const batchRec = custGroup.batchesMap.get(batchKey);
      batchRec.grossSales += grossSales;
      if (rowDiscount > batchRec.discount) batchRec.discount = rowDiscount;

      // Nhóm cấp 3: Gom sản phẩm trùng nhau của cùng 1 khách
      const prodName = s.products?.name || 'Sản phẩm đã xóa';
      const prodKey = s.product_id || prodName.toLowerCase();

      if (!custGroup.productsMap.has(prodKey)) {
        custGroup.productsMap.set(prodKey, {
          name: prodName,
          qty: 0,
          sales: 0,
          cost: 0,
          profit: 0
        });
      }

      const prodGroup = custGroup.productsMap.get(prodKey);
      prodGroup.qty += qty;
      prodGroup.sales += grossSales;
      prodGroup.cost += costAmt;
      prodGroup.profit += grossSales - costAmt;
    });

    // Chốt tổng doanh thu / giảm giá / lợi nhuận cho từng khách và từng ngày
    dayMap.forEach((dayGroup) => {
      dayGroup.customersMap.forEach((custGroup) => {
        let custDiscount = 0;
        custGroup.batchesMap.forEach((b) => {
          custDiscount += Math.min(b.grossSales, b.discount);
        });

        custGroup.totalDiscount = custDiscount;
        custGroup.totalSales = Math.max(0, custGroup.grossSales - custDiscount);
        custGroup.totalProfit = custGroup.totalSales - custGroup.totalCost;

        dayGroup.totalQty += custGroup.totalQty;
        dayGroup.totalDiscount += custGroup.totalDiscount;
        dayGroup.totalSales += custGroup.totalSales;
        dayGroup.totalCost += custGroup.totalCost;
        dayGroup.totalProfit += custGroup.totalProfit;
      });
    });

    const days = Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    // Cập nhật 4 thẻ KPI tổng
    const grandQty = days.reduce((sum, d) => sum + d.totalQty, 0);
    const grandSales = days.reduce((sum, d) => sum + d.totalSales, 0);
    const grandCost = days.reduce((sum, d) => sum + d.totalCost, 0);
    const grandProfit = days.reduce((sum, d) => sum + d.totalProfit, 0);

    if (totalQtyEl) totalQtyEl.textContent = App.formatNumber(grandQty);
    if (totalSalesEl) totalSalesEl.textContent = App.formatVND(grandSales);
    if (totalCostEl) totalCostEl.textContent = App.formatVND(grandCost);
    if (totalProfitEl) totalProfitEl.textContent = App.formatVND(grandProfit);

    if (days.length === 0) {
      containerEl.innerHTML = '<div class="card empty-cell">Chưa có đơn hàng đã thanh toán nào phù hợp.</div>';
      return;
    }

    containerEl.innerHTML = days.map((day) => {
      const customers = Array.from(day.customersMap.values())
        .sort((a, b) => b.totalSales - a.totalSales || a.name.localeCompare(b.name, 'vi'));

      const totalProductRows = customers.reduce((sum, c) => sum + c.productsMap.size, 0);
      const dayMargin = day.totalSales > 0 ? ((day.totalProfit / day.totalSales) * 100).toFixed(1) : '0.0';
      const dayTitle = day.date === 'unknown' ? 'Chưa có ngày' : `Ngày ${formatDateVN(day.date)}`;
      const modeTag = dateMode === 'order' ? 'Ngày đặt' : 'Thanh toán';

      let stt = 0;
      const bodyRowsHtml = customers.map((c) => {
        const typeLabel = c.type === 'wholesale' ? 'Khách sỉ' : 'Khách lẻ';
        const typeClass = c.type === 'wholesale' ? 'rev-badge-wholesale' : 'rev-badge-retail';

        let secondaryDateHtml = '';
        if (dateMode === 'order') {
          const compList = Array.from(c.completedDates).sort().map(formatDateVN).join(', ');
          secondaryDateHtml = compList
            ? `<span class="rev-meta-chip">Thanh toán: ${compList}</span>`
            : `<span class="rev-meta-chip">Thanh toán: —</span>`;
        } else {
          const orderList = Array.from(c.orderDates).sort().map(formatDateVN).join(', ');
          if (orderList) {
            secondaryDateHtml = `<span class="rev-meta-chip">Đặt ngày: ${orderList}</span>`;
          }
        }

        const customerHeaderRow = `
          <tr class="rev-customer-row">
            <td colspan="7">
              <div class="rev-customer-bar">
                <div class="rev-customer-left">
                  <strong class="rev-customer-name">${App.escapeHtml(c.name)}</strong>
                  ${c.contact ? `<span class="muted">(${App.escapeHtml(c.contact)})</span>` : ''}
                  <span class="badge ${typeClass}">${typeLabel}</span>
                  ${secondaryDateHtml}
                </div>
                <div class="rev-customer-right num">
                  <span class="muted">SL: <strong>${App.formatNumber(c.totalQty)}</strong></span>
                  <span class="muted">DT: <strong>${App.formatVND(c.totalSales)}</strong></span>
                  <span class="accent-text">Lãi: <strong>${App.formatVND(c.totalProfit)}</strong></span>
                </div>
              </div>
            </td>
          </tr>
        `;

        const products = Array.from(c.productsMap.values())
          .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name, 'vi'));

        const productRows = products.map((p) => {
          stt += 1;
          const margin = p.sales > 0 ? ((p.profit / p.sales) * 100).toFixed(1) : '0.0';

          return `
            <tr>
              <td class="col-stt muted">${stt}</td>
              <td><strong>${App.escapeHtml(p.name)}</strong></td>
              <td class="num col-qty">${App.formatNumber(p.qty)}</td>
              <td class="num col-price"><strong>${App.formatVND(p.sales)}</strong></td>
              <td class="num col-price muted">${App.formatVND(p.cost)}</td>
              <td class="num col-price accent-text" style="font-weight:700;">${App.formatVND(p.profit)}</td>
              <td class="num col-qty">${margin}%</td>
            </tr>
          `;
        }).join('');

        const discountRow = c.totalDiscount > 0
          ? `
            <tr>
              <td class="col-stt"></td>
              <td class="muted"><em>Giảm giá đơn hàng</em></td>
              <td class="num col-qty muted">—</td>
              <td class="num col-price error-text">-${App.formatVND(c.totalDiscount)}</td>
              <td class="num col-price muted">0 đ</td>
              <td class="num col-price error-text">-${App.formatVND(c.totalDiscount)}</td>
              <td class="num col-qty muted">—</td>
            </tr>
          `
          : '';

        return customerHeaderRow + productRows + discountRow;
      }).join('');

      const cardPaidDates = [...new Set(
        customers.flatMap((c) => Array.from(c.completedDates))
      )].sort();

      let footerLabel = `TỔNG ${dayTitle.toUpperCase()}`;
      if (dateMode === 'order' && cardPaidDates.length > 0) {
        const paidDatesText = cardPaidDates.map(formatDateVN).join(', ');
        footerLabel = cardPaidDates.length === 1
          ? `TỔNG NGÀY ${paidDatesText}`
          : `TỔNG (TT: ${paidDatesText})`;
      }

      const footerRowHtml = `
        <tr class="rev-total-row">
          <td colspan="2"><strong>${footerLabel}</strong></td>
          <td class="num col-qty"><strong>${App.formatNumber(day.totalQty)}</strong></td>
          <td class="num col-price"><strong>${App.formatVND(day.totalSales)}</strong></td>
          <td class="num col-price"><strong>${App.formatVND(day.totalCost)}</strong></td>
          <td class="num col-price accent-text"><strong>${App.formatVND(day.totalProfit)}</strong></td>
          <td class="num col-qty"><strong>${dayMargin}%</strong></td>
        </tr>
      `;

      return `
        <div class="group-card rev-day-card">
          <div class="group-header">
            <div class="group-title-wrap">
              <span class="group-title">${dayTitle}</span>
              <span class="badge">${modeTag}</span>
              <span class="badge">${customers.length} khách · ${totalProductRows} SP, SL ${App.formatNumber(day.totalQty)}</span>
            </div>
            <div class="rev-header-summary">
              <span class="muted">Doanh thu: <strong class="num" style="color:var(--text);">${App.formatVND(day.totalSales)}</strong></span>
              <span class="rev-profit-pill num">Lãi: ${App.formatVND(day.totalProfit)}</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="col-stt">STT</th>
                  <th>Sản phẩm</th>
                  <th class="num col-qty">SL</th>
                  <th class="num col-price">Doanh thu</th>
                  <th class="num col-price">Giá vốn</th>
                  <th class="num col-price">Lợi nhuận</th>
                  <th class="num col-qty">Biên lãi</th>
                </tr>
              </thead>
              <tbody>
                ${bodyRowsHtml}
                ${footerRowHtml}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');
  }

  if (viewSwitcherEl) {
    viewSwitcherEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-btn');
      if (!btn) return;
      dateMode = btn.dataset.mode;
      viewSwitcherEl.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      populateDateFilter();
      render();
    });
  }

  if (searchInput) searchInput.addEventListener('input', render);
  if (dateFilterEl) dateFilterEl.addEventListener('change', render);

  return { load };
})();