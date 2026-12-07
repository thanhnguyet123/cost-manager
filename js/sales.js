window.SalesPage = (() => {
  let products = [];
  let sales = [];
  let editingId = null;

  const form = document.getElementById('add-sale-form');
  const selectEl = document.getElementById('sale-product');
  const customerTypeEl = document.getElementById('sale-customer-type');
  const qtyInput = document.getElementById('sale-qty');
  const dateInput = document.getElementById('sale-date');
  const noteInput = document.getElementById('sale-note');
  const tbody = document.getElementById('sales-tbody');

  dateInput.value = new Date().toISOString().split('T')[0];

  async function load() {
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
    renderProductSelect();
    renderTable();
  }

  function renderProductSelect() {
    const current = selectEl.value;
    const opts = ['<option value="">-- Chọn sản phẩm --</option>'];
    products.forEach((p) => {
      opts.push(
        `<option value="${p.id}">${App.escapeHtml(p.name)} (Lẻ: ${App.formatVND(p.selling_price)} | Sỉ: ${App.formatVND(p.wholesale_price)})</option>`
      );
    });
    selectEl.innerHTML = opts.join('');
    if (current) selectEl.value = current;
  }

  function getUnitPrice(productId, customerType) {
    const p = products.find((item) => item.id === productId);
    if (!p) return 0;
    return customerType === 'wholesale'
      ? Number(p.wholesale_price) || 0
      : Number(p.selling_price) || 0;
  }

  function renderTable() {
    if (sales.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">Chưa có đơn bán hàng nào.</td></tr>';
      return;
    }

    tbody.innerHTML = sales.map((s) => {
      const lineTotal = (Number(s.unit_selling_price) || 0) * (Number(s.quantity_sold) || 0);
      const prodName = s.products ? s.products.name : '(Đã xóa)';
      const customerLabel = s.customer_type === 'wholesale' ? 'Khách sỉ' : 'Khách lẻ';

      if (editingId === s.id) {
        const prodOpts = products.map((p) =>
          `<option value="${p.id}" ${p.id === s.product_id ? 'selected' : ''}>${App.escapeHtml(p.name)}</option>`
        ).join('');

        return `
          <tr data-id="${s.id}">
            <td><input type="date" class="table-input edit-date" value="${App.escapeHtml(s.sold_at)}"></td>
            <td><select class="table-input edit-product">${prodOpts}</select></td>
            <td>
              <select class="table-input edit-customer">
                <option value="retail" ${s.customer_type !== 'wholesale' ? 'selected' : ''}>Khách lẻ</option>
                <option value="wholesale" ${s.customer_type === 'wholesale' ? 'selected' : ''}>Khách sỉ</option>
              </select>
            </td>
            <td><input type="number" min="1" step="1" class="table-input num edit-qty" value="${s.quantity_sold}"></td>
            <td><input type="number" min="0" step="1000" class="table-input num edit-price" value="${s.unit_selling_price}"></td>
            <td><input type="number" min="0" step="any" class="table-input num edit-cost" value="${s.unit_cost_snapshot}"></td>
            <td class="num col-total">${App.formatVND(lineTotal)}</td>
            <td><input type="text" class="table-input edit-note" value="${App.escapeHtml(s.note || '')}"></td>
            <td class="col-actions">
              <button class="btn btn-primary btn-sm" onclick="SalesPage.saveEdit('${s.id}')">Lưu</button>
              <button class="btn btn-ghost btn-sm" onclick="SalesPage.cancelEdit()">Hủy</button>
            </td>
          </tr>
        `;
      }

      return `
        <tr>
          <td class="col-date">${App.escapeHtml(s.sold_at)}</td>
          <td><strong>${App.escapeHtml(prodName)}</strong></td>
          <td>${customerLabel}</td>
          <td class="num">${App.formatNumber(s.quantity_sold)}</td>
          <td class="num">${App.formatVND(s.unit_selling_price)}</td>
          <td class="num muted">${App.formatVND(s.unit_cost_snapshot)}</td>
          <td class="num col-total">${App.formatVND(lineTotal)}</td>
          <td class="muted">${App.escapeHtml(s.note || '')}</td>
          <td class="col-actions">
            <button class="btn btn-ghost btn-sm" onclick="SalesPage.startEdit('${s.id}')">Sửa</button>
            <button class="btn btn-danger btn-sm" onclick="SalesPage.remove('${s.id}')">Xóa</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const product_id = selectEl.value;
    const product = products.find((p) => p.id === product_id);
    if (!product) {
      App.toast('Vui lòng chọn sản phẩm');
      return;
    }

    const customer_type = customerTypeEl.value;
    const unit_selling_price = getUnitPrice(product_id, customer_type);

    const payload = {
      product_id,
      customer_type,
      quantity_sold: parseInt(qtyInput.value, 10) || 1,
      unit_selling_price,
      unit_cost_snapshot: product.currentCost || 0,
      sold_at: dateInput.value || new Date().toISOString().split('T')[0],
      note: noteInput.value.trim()
    };

    const { error } = await db.from('sales').insert([payload]);
    if (error) {
      alert('Không lưu được đơn hàng. Chi tiết lỗi: ' + error.message);
      return;
    }

    qtyInput.value = '';
    noteInput.value = '';
    App.toast(`Đã ghi nhận bán ${payload.quantity_sold} ${product.name}`);
    await load();
  });

  function startEdit(id) {
    editingId = id;
    renderTable();
  }

  function cancelEdit() {
    editingId = null;
    renderTable();
  }

  async function saveEdit(id) {
    const row = tbody.querySelector(`tr[data-id="${id}"]`);
    if (!row) return;

    const payload = {
      sold_at: row.querySelector('.edit-date').value,
      product_id: row.querySelector('.edit-product').value,
      customer_type: row.querySelector('.edit-customer').value,
      quantity_sold: parseInt(row.querySelector('.edit-qty').value, 10) || 1,
      unit_selling_price: Number(row.querySelector('.edit-price').value) || 0,
      unit_cost_snapshot: Number(row.querySelector('.edit-cost').value) || 0,
      note: row.querySelector('.edit-note').value.trim()
    };

    const { error } = await db.from('sales').update(payload).eq('id', id);
    if (error) {
      alert('Lỗi cập nhật đơn hàng: ' + error.message);
      return;
    }

    editingId = null;
    App.toast('Đã cập nhật đơn bán hàng');
    await load();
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
  }

  return { load, startEdit, cancelEdit, saveEdit, remove };
})();