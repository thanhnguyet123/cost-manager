window.MaterialsPage = (() => {
  let materials = [];
  let editingId = null;

  const tbody = document.getElementById('materials-tbody');
  const searchInput = document.getElementById('mat-search');
  const countEl = document.getElementById('mat-count');
  const totalEl = document.getElementById('mat-total-value');
  const statusEl = document.getElementById('mat-status');
  const datalistEl = document.getElementById('materials-name-datalist');

  async function load() {
    const { data, error } = await db
      .from('materials')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(error.message)}</td></tr>`;
      return;
    }

    materials = data || [];
    renderDatalist();
    render();
  }

  function renderDatalist() {
    if (!datalistEl) return;
    datalistEl.innerHTML = materials
      .map((m) => `<option value="${App.escapeHtml(m.name)}"></option>`)
      .join('');
  }

  function render() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = keyword
      ? materials.filter((m) =>
        m.name.toLowerCase().includes(keyword) ||
        (m.note || '').toLowerCase().includes(keyword)
      )
      : materials;

    countEl.textContent = materials.length;
    const totalValue = materials.reduce((sum, m) => sum + (Number(m.unit_price) || 0), 0);
    totalEl.textContent = App.formatVND(totalValue);
    statusEl.textContent = keyword ? `Hiển thị ${filtered.length}/${materials.length} mục` : '';

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Không có nguyên liệu nào.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((m, idx) => {
      if (editingId === m.id) {
        return `
          <tr data-id="${m.id}">
            <td class="col-stt">${idx + 1}</td>
            <td><input type="text" class="table-input edit-name" value="${App.escapeHtml(m.name)}"></td>
            <td><input type="text" class="table-input edit-unit" value="${App.escapeHtml(m.unit || '')}"></td>
            <td><input type="number" min="0" step="100" class="table-input num edit-price" value="${m.unit_price || ''}" placeholder="0"></td>
            <td><input type="number" min="0" step="any" class="table-input num edit-qty" value="${m.purchased_qty || ''}" placeholder="0"></td>
            <td><input type="text" class="table-input edit-note" value="${App.escapeHtml(m.note || '')}"></td>
            <td class="col-actions">
              <button class="btn btn-primary btn-sm" onclick="MaterialsPage.saveEdit('${m.id}')">Lưu</button>
              <button class="btn btn-ghost btn-sm" onclick="MaterialsPage.cancelEdit()">Hủy</button>
            </td>
          </tr>
        `;
      }

      return `
        <tr>
          <td class="col-stt">${idx + 1}</td>
          <td><strong>${App.escapeHtml(m.name)}</strong></td>
          <td>${App.escapeHtml(m.unit || 'cái')}</td>
          <td class="num col-total">${App.formatVND(m.unit_price)}</td>
          <td class="num">${App.formatNumber(m.purchased_qty)}</td>
          <td class="muted">${App.escapeHtml(m.note || '')}</td>
          <td class="col-actions">
            <button class="btn btn-ghost btn-sm" onclick="MaterialsPage.startEdit('${m.id}')">Sửa</button>
            <button class="btn btn-danger btn-sm" onclick="MaterialsPage.remove('${m.id}', '${App.escapeHtml(m.name)}')">Xóa</button>
          </td>
        </tr>
      `;
    }).join('');

    if (editingId) {
      const row = tbody.querySelector(`tr[data-id="${editingId}"]`);
      if (row) {
        row.querySelector('.edit-price')?.focus();
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') saveEdit(editingId);
          if (e.key === 'Escape') cancelEdit();
        });
      }
    }
  }

  // Đồng bộ đơn giá lẻ = Tổng thành tiền / Tổng SL mua (không tự thêm ghi chú)
  // Đồng bộ đơn giá lẻ = Tổng thành tiền / Tổng SL mua (riêng Kẽm cố định 170đ / sợi)
  async function syncToUnitCost(name, unit, unit_price, purchased_qty) {
    const isKem = name.trim().toLowerCase() === 'kẽm';

    const calculatedUnitCost = isKem
      ? 170
      : (purchased_qty > 0 ? Math.round(unit_price / purchased_qty) : unit_price);

    const retailUnit = isKem ? 'sợi' : (unit || 'cái');

    const { data: existing } = await db
      .from('material_costs')
      .select('id')
      .ilike('name', name)
      .limit(1);

    if (existing && existing.length > 0) {
      await db.from('material_costs').update({
        unit: retailUnit,
        unit_cost: calculatedUnitCost,
        updated_at: new Date().toISOString()
      }).eq('id', existing[0].id);
    } else {
      await db.from('material_costs').insert([{
        name,
        unit: retailUnit,
        unit_cost: calculatedUnitCost,
        note: ''
      }]);
    }

    return calculatedUnitCost;
  }

  // Thêm nguyên liệu mới hoặc cộng dồn nếu tên đã tồn tại
  document.getElementById('add-material-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('mat-name').value.trim();
    const unit = document.getElementById('mat-unit').value.trim() || 'cái';
    const unit_price = Number(document.getElementById('mat-price').value) || 0;
    const purchased_qty = Number(document.getElementById('mat-qty').value) || 0;
    const note = document.getElementById('mat-note').value.trim();

    if (!name) return;

    const existingMat = materials.find(
      (m) => m.name.trim().toLowerCase() === name.toLowerCase()
    );

    if (existingMat) {
      const newTotalPrice = (Number(existingMat.unit_price) || 0) + unit_price;
      const newTotalQty = (Number(existingMat.purchased_qty) || 0) + purchased_qty;
      const newNote = note
        ? (existingMat.note ? `${existingMat.note}; ${note}` : note)
        : existingMat.note;

      const { error } = await db
        .from('materials')
        .update({
          unit_price: newTotalPrice,
          purchased_qty: newTotalQty,
          note: newNote,
          updated_at: new Date().toISOString()
        })
        .eq('id', existingMat.id);

      if (error) {
        App.toast('Lỗi khi cộng dồn: ' + error.message);
        return;
      }

      const unitCost = await syncToUnitCost(existingMat.name, existingMat.unit, newTotalPrice, newTotalQty);
      App.toast(`Đã cộng dồn "${existingMat.name}" (Tổng: ${App.formatVND(newTotalPrice)} / ${App.formatNumber(newTotalQty)} — Đơn giá lẻ: ${App.formatVND(unitCost)})`);
    } else {
      const { error } = await db
        .from('materials')
        .insert([{ name, unit, unit_price, purchased_qty, note }]);

      if (error) {
        App.toast('Lỗi khi thêm: ' + error.message);
        return;
      }

      const unitCost = await syncToUnitCost(name, unit, unit_price, purchased_qty);
      App.toast(`Đã thêm "${name}" (Đơn giá lẻ: ${App.formatVND(unitCost)})`);
    }

    e.target.reset();
    document.getElementById('mat-unit').value = 'cái';
    document.getElementById('mat-name').focus();
    await load();
  });

  function startEdit(id) {
    editingId = id;
    render();
  }

  function cancelEdit() {
    editingId = null;
    render();
  }

  async function saveEdit(id) {
    const row = tbody.querySelector(`tr[data-id="${id}"]`);
    if (!row) return;

    const payload = {
      name: row.querySelector('.edit-name').value.trim(),
      unit: row.querySelector('.edit-unit').value.trim() || 'cái',
      unit_price: Number(row.querySelector('.edit-price').value) || 0,
      purchased_qty: Number(row.querySelector('.edit-qty').value) || 0,
      note: row.querySelector('.edit-note').value.trim(),
      updated_at: new Date().toISOString()
    };

    if (!payload.name) {
      App.toast('Tên nguyên liệu không được để trống');
      return;
    }

    const { error } = await db.from('materials').update(payload).eq('id', id);
    if (error) {
      App.toast('Lỗi cập nhật: ' + error.message);
      return;
    }

    const unitCost = await syncToUnitCost(payload.name, payload.unit, payload.unit_price, payload.purchased_qty);

    editingId = null;
    App.toast(`Đã lưu (Đơn giá lẻ: ${App.formatVND(unitCost)})`);
    await load();
  }

  async function remove(id, name) {
    if (!confirm(`Xóa nguyên liệu "${name}" khỏi Sổ nhập hàng?`)) return;

    const { error } = await db.from('materials').delete().eq('id', id);
    if (error) {
      App.toast('Lỗi xóa: ' + error.message);
      return;
    }

    App.toast(`Đã xóa "${name}"`);
    await load();
  }

  searchInput.addEventListener('input', render);

  return {
    load,
    startEdit,
    cancelEdit,
    saveEdit,
    remove,
    getAll: () => materials
  };
})();