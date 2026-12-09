window.RevenuePage = (() => {
  let paidSales = [];
  let prodCostMap = {};

  const searchInput = document.getElementById('rev-search');
  const dateFilterEl = document.getElementById('rev-date-filter');
  const totalQtyEl = document.getElementById('rev-total-qty');
  const totalSalesEl = document.getElementById('rev-total-sales');
  const totalCostEl = document.getElementById('rev-total-cost');
  const totalProfitEl = document.getElementById('rev-total-profit');
  const containerEl = document.getElementById('revenue-by-date-container');

  function formatDateVN(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

  async function load() {
    if (!containerEl) return;

    const [matRes, prodRes, saleRes] = await Promise.all([
      db.from('material_costs').select('id, unit_cost'),
      db.from('products').select('id, name, product_materials(material_id, quantity)'),
      db.from('sales')
        .select('*, products(name)')
        .eq('is_paid', true)
        .order('sold_at', { ascending: false })
    ]);

    if (matRes.error || prodRes.error || saleRes.error) {
      const msg = matRes.error?.message || prodRes.error?.message || saleRes.error?.message;
      containerEl.innerHTML = `<div class="card empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(msg)}</div>`;
      return;
    }

    const matPriceMap = {};
    (matRes.data || []).forEach((m) => {
      matPriceMap[m.id] = Number(m.unit_cost) || 0;
    });

    prodCostMap = {};
    (prodRes.data || []).forEach((p) => {
      prodCostMap[p.id] = (p.product_materials || []).reduce(
        (sum, pm) => sum + (matPriceMap[pm.material_id] || 0) * (Number(pm.quantity) || 0),
        0
      );
    });

    paidSales = saleRes.data || [];
    renderDateFilter();
    render();
  }

  function renderDateFilter() {
    if (!dateFilterEl) return;
    const currentSelected = dateFilterEl.value;
    const uniqueDatesDesc = [...new Set(paidSales.map((s) => s.sold_at).filter(Boolean))]
      .sort()
      .reverse();

    const opts = ['<option value="">-- Tất cả các ngày --</option>'];
    uniqueDatesDesc.forEach((dateStr) => {
      opts.push(`<option value="${dateStr}">Ngày ${formatDateVN(dateStr)}</option>`);
    });

    dateFilterEl.innerHTML = opts.join('');
    if (currentSelected && uniqueDatesDesc.includes(currentSelected)) {
      dateFilterEl.value = currentSelected;
    } else {
      dateFilterEl.value = '';
    }
  }

  function render() {
    if (!containerEl) return;

    const selectedDate = dateFilterEl ? dateFilterEl.value : '';
    const keyword = (searchInput?.value || '').trim().toLowerCase();

    const filtered = paidSales.filter((s) => {
      if (selectedDate && s.sold_at !== selectedDate) return false;
      if (!keyword) return true;

      const prodName = (s.products?.name || '(Sản phẩm đã xóa)').toLowerCase();
      const isoDate = (s.sold_at || '').toLowerCase();
      const vnDate = formatDateVN(s.sold_at).toLowerCase();
      return prodName.includes(keyword) || isoDate.includes(keyword) || vnDate.includes(keyword);
    });

    if (filtered.length === 0) {
      if (totalQtyEl) totalQtyEl.textContent = '0';
      if (totalSalesEl) totalSalesEl.textContent = '0 đ';
      if (totalCostEl) totalCostEl.textContent = '0 đ';
      if (totalProfitEl) totalProfitEl.textContent = '0 đ';
      containerEl.innerHTML = '<div class="card empty-cell">Chưa có đơn hàng nào đã thanh toán.</div>';
      return;
    }

    let grandQty = 0;
    let grandSales = 0;
    let grandCost = 0;

    filtered.forEach((s) => {
      const qty = Number(s.quantity_sold) || 0;
      const revenue = (Number(s.unit_selling_price) || 0) * qty;
      const snapCost = Number(s.unit_cost_snapshot) || 0;
      const unitCost = snapCost > 0 ? snapCost : (prodCostMap[s.product_id] || 0);
      const cost = unitCost * qty;

      grandQty += qty;
      grandSales += revenue;
      grandCost += cost;
    });

    const grandProfit = grandSales - grandCost;
    if (totalQtyEl) totalQtyEl.textContent = App.formatNumber(grandQty);
    if (totalSalesEl) totalSalesEl.textContent = App.formatVND(grandSales);
    if (totalCostEl) totalCostEl.textContent = App.formatVND(grandCost);
    if (totalProfitEl) totalProfitEl.textContent = App.formatVND(grandProfit);

    const uniqueDatesDesc = [...new Set(filtered.map((s) => s.sold_at))].sort().reverse();

    containerEl.innerHTML = uniqueDatesDesc.map((dateStr) => {
      const daySales = filtered.filter((s) => s.sold_at === dateStr);
      const byProduct = new Map();
      let dayQty = 0;
      let daySalesTotal = 0;
      let dayCostTotal = 0;

      daySales.forEach((s) => {
        const key = s.product_id || 'deleted';
        const name = s.products?.name || '(Sản phẩm đã xóa)';
        const qty = Number(s.quantity_sold) || 0;
        const revenue = (Number(s.unit_selling_price) || 0) * qty;
        const snapCost = Number(s.unit_cost_snapshot) || 0;
        const unitCost = snapCost > 0 ? snapCost : (prodCostMap[s.product_id] || 0);
        const cost = unitCost * qty;

        if (!byProduct.has(key)) {
          byProduct.set(key, { name, qty: 0, revenue: 0, cost: 0 });
        }
        const item = byProduct.get(key);
        item.qty += qty;
        item.revenue += revenue;
        item.cost += cost;

        dayQty += qty;
        daySalesTotal += revenue;
        dayCostTotal += cost;
      });

      const dayProfit = daySalesTotal - dayCostTotal;
      const dayMargin = daySalesTotal > 0 ? ((dayProfit / daySalesTotal) * 100).toFixed(1) : '0.0';
      const rows = Array.from(byProduct.values()).sort((a, b) => b.revenue - a.revenue);

      const rowsHtml = rows.map((r, idx) => {
        const profit = r.revenue - r.cost;
        const margin = r.revenue > 0 ? ((profit / r.revenue) * 100).toFixed(1) : '0.0';

        return `
          <tr>
            <td class="col-stt">${idx + 1}</td>
            <td><strong>${App.escapeHtml(r.name)}</strong></td>
            <td class="num col-qty">${App.formatNumber(r.qty)}</td>
            <td class="num col-total">${App.formatVND(r.revenue)}</td>
            <td class="num col-total muted">${App.formatVND(r.cost)}</td>
            <td class="num col-total ${profit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(profit)}</td>
            <td class="num col-unit">${margin}%</td>
          </tr>
        `;
      }).join('');

      return `
        <div class="group-card">
          <div class="group-header">
            <div class="group-title-wrap">
              <span class="group-title">Ngày ${formatDateVN(dateStr)}</span>
              <span class="badge">${rows.length} SP, SL ${App.formatNumber(dayQty)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
              <span class="muted" style="font-size:13px;">Doanh thu: <strong class="num" style="color:var(--text);">${App.formatVND(daySalesTotal)}</strong></span>
              <span class="group-total num ${dayProfit < 0 ? 'error-text' : 'accent-text'}">Lãi: ${App.formatVND(dayProfit)}</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="col-stt">STT</th>
                  <th>Sản phẩm</th>
                  <th class="num col-qty">Tổng SL bán</th>
                  <th class="num col-total">Tổng doanh thu</th>
                  <th class="num col-total">Tổng giá vốn</th>
                  <th class="num col-total">Lợi nhuận</th>
                  <th class="num col-unit">Biên lãi</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
              <tfoot>
                <tr style="font-weight:700;">
                  <td colspan="2">TỔNG NGÀY ${formatDateVN(dateStr)}</td>
                  <td class="num col-qty">${App.formatNumber(dayQty)}</td>
                  <td class="num col-total">${App.formatVND(daySalesTotal)}</td>
                  <td class="num col-total">${App.formatVND(dayCostTotal)}</td>
                  <td class="num col-total ${dayProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(dayProfit)}</td>
                  <td class="num col-unit">${dayMargin}%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `;
    }).join('');
  }

  if (dateFilterEl) dateFilterEl.addEventListener('change', render);
  if (searchInput) searchInput.addEventListener('input', render);

  return { load };
})();