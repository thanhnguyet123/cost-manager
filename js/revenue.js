window.RevenuePage = (() => {
  const tbody = document.getElementById('revenue-tbody');
  const tfoot = document.getElementById('revenue-tfoot');

  async function load() {
    const { data, error } = await db
      .from('sales')
      .select('product_id, quantity_sold, unit_selling_price, unit_cost_snapshot, products(name)');

    if (error) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(error.message)}</td></tr>`;
      return;
    }

    const grouped = {};
    (data || []).forEach((s) => {
      const key = s.product_id;
      const name = s.products ? s.products.name : '(Sản phẩm đã xóa)';
      const qty = Number(s.quantity_sold) || 0;
      const rev = (Number(s.unit_selling_price) || 0) * qty;
      const cost = (Number(s.unit_cost_snapshot) || 0) * qty;

      if (!grouped[key]) {
        grouped[key] = { name, qty: 0, rev: 0, cost: 0 };
      }
      grouped[key].qty += qty;
      grouped[key].rev += rev;
      grouped[key].cost += cost;
    });

    const rows = Object.values(grouped).sort((a, b) => b.rev - a.rev);

    const grandQty = rows.reduce((s, r) => s + r.qty, 0);
    const grandRev = rows.reduce((s, r) => s + r.rev, 0);
    const grandCost = rows.reduce((s, r) => s + r.cost, 0);
    const grandProfit = grandRev - grandCost;
    const grandMargin = grandRev > 0 ? ((grandProfit / grandRev) * 100).toFixed(1) : '0.0';

    document.getElementById('rev-total-qty').textContent = App.formatNumber(grandQty);
    document.getElementById('rev-total-sales').textContent = App.formatVND(grandRev);
    document.getElementById('rev-total-cost').textContent = App.formatVND(grandCost);
    document.getElementById('rev-total-profit').textContent = App.formatVND(grandProfit);

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Chưa có dữ liệu doanh thu.</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = rows.map((r, idx) => {
      const profit = r.rev - r.cost;
      const margin = r.rev > 0 ? ((profit / r.rev) * 100).toFixed(1) : '0.0';
      return `
        <tr>
          <td class="col-stt">${idx + 1}</td>
          <td><strong>${App.escapeHtml(r.name)}</strong></td>
          <td class="num">${App.formatNumber(r.qty)}</td>
          <td class="num col-total">${App.formatVND(r.rev)}</td>
          <td class="num muted">${App.formatVND(r.cost)}</td>
          <td class="num ${profit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(profit)}</td>
          <td class="num">${margin}%</td>
        </tr>
      `;
    }).join('');

    tfoot.innerHTML = `
      <tr>
        <td colspan="2">TỔNG CỘNG</td>
        <td class="num">${App.formatNumber(grandQty)}</td>
        <td class="num">${App.formatVND(grandRev)}</td>
        <td class="num">${App.formatVND(grandCost)}</td>
        <td class="num accent-text">${App.formatVND(grandProfit)}</td>
        <td class="num">${grandMargin}%</td>
      </tr>
    `;
  }

  return { load };
})();