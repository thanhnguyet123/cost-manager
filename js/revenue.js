window.RevenuePage = (() => {
  const totalQtyEl = document.getElementById('rev-total-qty');
  const totalSalesEl = document.getElementById('rev-total-sales');
  const totalCostEl = document.getElementById('rev-total-cost');
  const totalProfitEl = document.getElementById('rev-total-profit');
  const tbody = document.getElementById('revenue-tbody');
  const tfoot = document.getElementById('revenue-tfoot');

  async function load() {
    const [matRes, prodRes, saleRes] = await Promise.all([
      db.from('material_costs').select('id, unit_cost'),
      db.from('products').select('id, name, product_materials(material_id, quantity)'),
      db.from('sales')
        .select('*, products(name)')
        .eq('is_paid', true)
    ]);

    if (matRes.error || prodRes.error || saleRes.error) {
      const msg = matRes.error?.message || prodRes.error?.message || saleRes.error?.message;
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(msg)}</td></tr>`;
      tfoot.innerHTML = '';
      return;
    }

    const matPriceMap = {};
    (matRes.data || []).forEach((m) => {
      matPriceMap[m.id] = Number(m.unit_cost) || 0;
    });

    const prodCostMap = {};
    (prodRes.data || []).forEach((p) => {
      prodCostMap[p.id] = (p.product_materials || []).reduce(
        (sum, pm) => sum + (matPriceMap[pm.material_id] || 0) * (Number(pm.quantity) || 0),
        0
      );
    });

    const paidSales = saleRes.data || [];
    render(paidSales, prodCostMap);
  }

  function render(salesList, prodCostMap) {
    if (salesList.length === 0) {
      totalQtyEl.textContent = '0';
      totalSalesEl.textContent = '0 đ';
      totalCostEl.textContent = '0 đ';
      totalProfitEl.textContent = '0 đ';
      tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Chưa có đơn hàng nào đã thanh toán.</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    const byProduct = new Map();
    let grandQty = 0;
    let grandSales = 0;
    let grandCost = 0;

    salesList.forEach((s) => {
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

      grandQty += qty;
      grandSales += revenue;
      grandCost += cost;
    });

    const grandProfit = grandSales - grandCost;
    const grandMargin = grandSales > 0 ? ((grandProfit / grandSales) * 100).toFixed(1) : '0.0';

    totalQtyEl.textContent = App.formatNumber(grandQty);
    totalSalesEl.textContent = App.formatVND(grandSales);
    totalCostEl.textContent = App.formatVND(grandCost);
    totalProfitEl.textContent = App.formatVND(grandProfit);

    const rows = Array.from(byProduct.values()).sort((a, b) => b.revenue - a.revenue);

    tbody.innerHTML = rows.map((r, idx) => {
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

    tfoot.innerHTML = `
      <tr style="font-weight:700;">
        <td colspan="2">TỔNG CỘNG</td>
        <td class="num col-qty">${App.formatNumber(grandQty)}</td>
        <td class="num col-total">${App.formatVND(grandSales)}</td>
        <td class="num col-total">${App.formatVND(grandCost)}</td>
        <td class="num col-total ${grandProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(grandProfit)}</td>
        <td class="num col-unit">${grandMargin}%</td>
      </tr>
    `;
  }

  return { load };
})();