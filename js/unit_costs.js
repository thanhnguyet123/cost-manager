window.UnitCostsPage = (() => {
  let items = [];
  let editingId = null;

  const tbody = document.getElementById('unit-costs-tbody');
  const searchInput = document.getElementById('uc-search');
  const countEl = document.getElementById('uc-count');

  async function load() {
    const { data, error } = await db
      .from('material_costs')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(error.message)}</td></tr>`;
      return;
    }

    items = data || [];
    render();
  }

  function render() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = keyword
      ? items.filter((i) =>
          i.name.toLowerCase().includes(keyword) ||
          (i.note || '').toLowerCase().includes(keyword)
        )
      : items;

    countEl.textContent = items.length;

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Chưa có đơn giá nguyên liệu nào.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((item, idx) => {
      if (editingId === item.id) {
        return `
          <tr data-id="${item.id}">
            <td class="col-stt">${idx + 1}</td>
            <td><input type="text" class="table-input edit-name" value="${App.escapeHtml(item.name)}"></td>
            <td><input type="text" class="table-input edit-unit" value="${App.escapeHtml(item.unit || 'cái')}"></td>
            <td><input type="number" min="0" step="any" class="table-input num edit-cost" value="${item.unit_cost}"></td>
            <td><input type="text" class="table-input edit-note" value="${App.escapeHtml(item.note || '')}"></td>
            <td class="col-actions">
              <button class="btn btn-primary btn-sm" onclick="UnitCostsPage.saveEdit('${item.id}')">Lưu</button>
              <button class="btn btn-ghost btn-sm" onclick="UnitCostsPage.cancelEdit()">Hủy</button>
            </td>
          </tr>
        `;
      }

      return `
        <tr>
          <td class="col-stt">${idx + 1}</td>
          <td><strong>${App.escapeHtml(item.name)}</strong></td>
          <td>${App.escapeHtml(item.unit || 'cái')}</td>
          <td class="num col-total">${App.formatVND(item.unit_cost)}</td>
          <td class="muted">${App.escapeHtml(item.note || '')}</td>
          <td class="col-actions">
            <button class="btn btn-ghost btn-sm" onclick="UnitCostsPage.startEdit('${item.id}')">Sửa</button>
            <button class="btn btn-danger btn-sm" onclick="UnitCostsPage.remove('${item.id}', '${App.escapeHtml(item.name)}')">Xóa</button>
          </td>
        </tr>
      `;
    }).join('');

    if (editingId) {
      const row = tbody.querySelector(`tr[data-id="${editingId}"]`);
      if (row) {
        row.querySelector('.edit-cost')?.focus();
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') saveEdit(editingId);
          if (e.key === 'Escape') cancelEdit();
        });
      }
    }
  }

  document.getElementById('add-unit-cost-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('uc-name').value.trim();
    const unit = document.getElementById('uc-unit').value.trim() || 'cái';
    const unit_cost = Number(document.getElementById('uc-cost').value) || 0;
    const note = document.getElementById('uc-note').value.trim();

    if (!name) return;

    const { error } = await db.from('material_costs').insert([{ name, unit, unit_cost, note }]);
    if (error) {
      App.toast('Lỗi khi thêm: ' + error.message);
      return;
    }

    e.target.reset();
    document.getElementById('uc-unit').value = 'cái';
    document.getElementById('uc-name').focus();
    App.toast(`Đã thêm "${name}"`);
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
      unit_cost: Number(row.querySelector('.edit-cost').value) || 0,
      note: row.querySelector('.edit-note').value.trim(),
      updated_at: new Date().toISOString()
    };

    if (!payload.name) {
      App.toast('Tên nguyên liệu không được để trống');
      return;
    }

    const { error } = await db.from('material_costs').update(payload).eq('id', id);
    if (error) {
      App.toast('Lỗi cập nhật: ' + error.message);
      return;
    }

    editingId = null;
    App.toast('Đã lưu đơn giá lẻ');
    await load();
  }

  async function remove(id, name) {
    if (!confirm(`Xóa "${name}" khỏi bảng Đơn giá lẻ?`)) return;

    const { error } = await db.from('material_costs').delete().eq('id', id);
    if (error) {
      if (error.code === '23503') {
        App.toast('Không thể xóa: nguyên liệu đang được dùng trong công thức sản phẩm.');
      } else {
        App.toast('Lỗi xóa: ' + error.message);
      }
      return;
    }

    App.toast(`Đã xóa "${name}"`);
    await load();
  }

  searchInput.addEventListener('input', render);

  return { load, startEdit, cancelEdit, saveEdit, remove };
})();