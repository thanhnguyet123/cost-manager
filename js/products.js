window.ProductsPage = (() => {
  let materials = [];
  let products = [];
  let editingProductId = null;
  let editingImageUrl = '';

  const addForm = document.getElementById('product-form');
  const addSubmitBtn = document.getElementById('prod-submit-btn');
  const addNameInput = document.getElementById('prod-name');
  const addPriceInput = document.getElementById('prod-selling-price');
  const addWholesaleInput = document.getElementById('prod-wholesale-price');
  const addImageInput = document.getElementById('prod-image');
  const addImgPreview = document.getElementById('prod-img-preview');
  const addImgPlaceholder = document.getElementById('prod-img-placeholder');
  const addRecipeRowsEl = document.getElementById('recipe-rows');
  const addLiveCostEl = document.getElementById('prod-live-cost');

  const modal = document.getElementById('edit-product-modal');
  const modalTitle = document.getElementById('edit-modal-title');
  const editForm = document.getElementById('edit-product-form');
  const editSubmitBtn = document.getElementById('edit-prod-submit-btn');
  const editNameInput = document.getElementById('edit-prod-name');
  const editPriceInput = document.getElementById('edit-prod-selling-price');
  const editWholesaleInput = document.getElementById('edit-prod-wholesale-price');
  const editImageInput = document.getElementById('edit-prod-image');
  const editImgPreview = document.getElementById('edit-prod-img-preview');
  const editImgPlaceholder = document.getElementById('edit-prod-img-placeholder');
  const editRecipeRowsEl = document.getElementById('edit-recipe-rows');
  const editLiveCostEl = document.getElementById('edit-prod-live-cost');

  const matDatalistEl = document.getElementById('material-costs-datalist');
  const prodDatalistEl = document.getElementById('products-name-datalist');
  const tbody = document.getElementById('products-tbody');
  const searchInput = document.getElementById('prod-search');

  async function load() {
    const [matRes, prodRes] = await Promise.all([
      db.from('material_costs').select('*').order('name', { ascending: true }),
      db.from('products')
        .select('*, product_materials(id, material_id, quantity)')
        .order('created_at', { ascending: false })
    ]);

    if (matRes.error || prodRes.error) {
      App.toast('Lỗi tải dữ liệu sản phẩm');
      return;
    }

    materials = matRes.data || [];
    products = prodRes.data || [];

    renderDatalists();

    if (addRecipeRowsEl && addLiveCostEl) {
      if (addRecipeRowsEl.children.length === 0) {
        addRecipeRow(addRecipeRowsEl, addLiveCostEl);
      } else {
        updateLiveCost(addRecipeRowsEl, addLiveCostEl);
      }
    }

    renderTable();
  }

  function renderDatalists() {
    if (matDatalistEl) {
      matDatalistEl.innerHTML = materials.map((m) =>
        `<option value="${App.escapeHtml(m.name)}">${App.formatVND(m.unit_cost)} / ${App.escapeHtml(m.unit || 'cái')}</option>`
      ).join('');
    }
    if (prodDatalistEl) {
      prodDatalistEl.innerHTML = products.map((p) =>
        `<option value="${App.escapeHtml(p.name)}"></option>`
      ).join('');
    }
  }

  function getMaterialMap() {
    const map = {};
    materials.forEach((m) => { map[m.id] = m; });
    return map;
  }

  function findMaterialByName(inputName) {
    const clean = (inputName || '').trim().toLowerCase();
    if (!clean) return null;
    return materials.find((m) => m.name.toLowerCase() === clean) || null;
  }

  function addRecipeRow(containerEl, liveCostEl, materialId = '', qty = '') {
    if (!containerEl || !liveCostEl) return;
    const mat = materials.find((m) => m.id === materialId);
    const initialName = mat ? mat.name : '';

    const row = document.createElement('div');
    row.className = 'recipe-row';
    row.innerHTML = `
      <input type="text" list="material-costs-datalist" class="recipe-input" value="${App.escapeHtml(initialName)}" placeholder="Gõ hoặc chọn nguyên liệu...">
      <input type="number" class="recipe-qty num" min="0" step="any" value="${qty}" placeholder="SL">
      <span class="recipe-unit-price num">0 đ</span>
      <span class="recipe-line-cost num">0 đ</span>
      <button type="button" class="btn btn-danger btn-sm remove-row-btn" title="Xóa dòng">X</button>
    `;

    row.querySelector('.recipe-input').addEventListener('input', () => updateLiveCost(containerEl, liveCostEl));
    row.querySelector('.recipe-qty').addEventListener('input', () => updateLiveCost(containerEl, liveCostEl));
    row.querySelector('.remove-row-btn').addEventListener('click', () => {
      row.remove();
      if (containerEl.children.length === 0) addRecipeRow(containerEl, liveCostEl);
      updateLiveCost(containerEl, liveCostEl);
    });

    containerEl.appendChild(row);
    updateLiveCost(containerEl, liveCostEl);
  }

  function updateLiveCost(containerEl, liveCostEl) {
    if (!containerEl || !liveCostEl) return;
    let total = 0;

    containerEl.querySelectorAll('.recipe-row').forEach((row) => {
      const matName = row.querySelector('.recipe-input').value;
      const qty = Number(row.querySelector('.recipe-qty').value) || 0;
      const mat = findMaterialByName(matName);
      const unitCost = mat ? Number(mat.unit_cost) || 0 : 0;
      const lineCost = unitCost * qty;
      total += lineCost;

      row.querySelector('.recipe-unit-price').textContent = mat ? App.formatVND(unitCost) : 'Chưa khớp';
      row.querySelector('.recipe-line-cost').textContent = App.formatVND(lineCost);
    });

    liveCostEl.textContent = App.formatVND(total);
  }

  function collectRecipeItems(containerEl) {
    const items = [];
    let hasUnmatched = false;
    if (!containerEl) return { items, hasUnmatched };

    containerEl.querySelectorAll('.recipe-row').forEach((row) => {
      const matName = row.querySelector('.recipe-input').value.trim();
      const quantity = Number(row.querySelector('.recipe-qty').value) || 0;
      if (!matName) return;
      const mat = findMaterialByName(matName);
      if (!mat) {
        hasUnmatched = true;
      } else if (quantity > 0) {
        items.push({ material_id: mat.id, quantity });
      }
    });

    return { items, hasUnmatched };
  }

  function calcProductCost(product, matMap) {
    return (product.product_materials || []).reduce((sum, pm) => {
      const m = matMap[pm.material_id];
      return sum + (m ? Number(m.unit_cost) * Number(pm.quantity) : 0);
    }, 0);
  }

  function renderTable() {
    if (!tbody) return;
    const matMap = getMaterialMap();
    const keyword = (searchInput?.value || '').trim().toLowerCase();
    const filtered = keyword
      ? products.filter((p) => p.name.toLowerCase().includes(keyword))
      : products;

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">Chưa có sản phẩm nào.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((p) => {
      const cost = calcProductCost(p, matMap);
      const sell = Number(p.selling_price) || 0;
      const wholesale = Number(p.wholesale_price) || 0;
      const retailProfit = sell - cost;
      const wholesaleProfit = wholesale - cost;

      const recipeText = (p.product_materials || []).map((pm) => {
        const m = matMap[pm.material_id];
        return m ? `${App.escapeHtml(m.name)} × ${App.formatNumber(pm.quantity)}` : '';
      }).filter(Boolean).join(', ');

      const thumbHtml = p.image_url
        ? `<img src="${App.escapeHtml(p.image_url)}" class="thumb" alt="">`
        : '<div class="thumb-empty">Trống</div>';

      return `
        <tr class="clickable-row" onclick="ProductsPage.startEdit('${p.id}')" title="Bấm vào hàng để sửa">
          <td class="col-img">${thumbHtml}</td>
          <td><strong>${App.escapeHtml(p.name)}</strong></td>
          <td class="recipe-summary">${recipeText || 'Chưa có nguyên liệu'}</td>
          <td class="num">${App.formatVND(cost)}</td>
          <td class="num">${App.formatVND(sell)}</td>
          <td class="num muted">${App.formatVND(wholesale)}</td>
          <td class="num ${retailProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(retailProfit)}</td>
          <td class="num ${wholesaleProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(wholesaleProfit)}</td>
          <td class="col-actions">
            <button class="btn btn-danger btn-sm" onclick="event.stopPropagation(); ProductsPage.remove('${p.id}', '${App.escapeHtml(p.name)}')">Xóa</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function uploadImage(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    const filePath = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await db.storage.from('product-images').upload(filePath, file);
    if (error) throw error;
    const { data } = db.storage.from('product-images').getPublicUrl(filePath);
    return data.publicUrl;
  }

  function resetAddForm() {
    if (addForm) addForm.reset();
    if (addImgPreview) {
      addImgPreview.src = '';
      addImgPreview.classList.add('hidden');
    }
    if (addImgPlaceholder) addImgPlaceholder.classList.remove('hidden');
    if (addRecipeRowsEl) {
      addRecipeRowsEl.innerHTML = '';
      addRecipeRow(addRecipeRowsEl, addLiveCostEl);
    }
  }

  function openModal() {
    if (modal) modal.classList.remove('hidden');
  }

  function closeModal() {
    editingProductId = null;
    editingImageUrl = '';
    if (editForm) editForm.reset();
    if (modal) modal.classList.add('hidden');
  }

  function startEdit(id) {
    const p = products.find((item) => item.id === id);
    if (!p) return;

    editingProductId = p.id;
    editingImageUrl = p.image_url || '';
    if (modalTitle) modalTitle.textContent = `Sửa sản phẩm: ${p.name}`;
    if (editNameInput) editNameInput.value = p.name;
    if (editPriceInput) editPriceInput.value = p.selling_price || '';
    if (editWholesaleInput) editWholesaleInput.value = p.wholesale_price || '';
    if (editImageInput) editImageInput.value = '';

    if (editImgPreview && editImgPlaceholder) {
      if (editingImageUrl) {
        editImgPreview.src = editingImageUrl;
        editImgPreview.classList.remove('hidden');
        editImgPlaceholder.classList.add('hidden');
      } else {
        editImgPreview.src = '';
        editImgPreview.classList.add('hidden');
        editImgPlaceholder.classList.remove('hidden');
      }
    }

    if (editRecipeRowsEl) {
      editRecipeRowsEl.innerHTML = '';
      if (p.product_materials && p.product_materials.length > 0) {
        p.product_materials.forEach((pm) => addRecipeRow(editRecipeRowsEl, editLiveCostEl, pm.material_id, pm.quantity));
      } else {
        addRecipeRow(editRecipeRowsEl, editLiveCostEl);
      }
    }

    openModal();
  }

  async function remove(id, name) {
    if (!confirm(`Xóa sản phẩm "${name}"? Toàn bộ lịch sử bán của sản phẩm này cũng sẽ bị xóa.`)) return;
    const { error } = await db.from('products').delete().eq('id', id);
    if (error) {
      App.toast('Lỗi xóa sản phẩm: ' + error.message);
      return;
    }
    App.toast(`Đã xóa "${name}"`);
    await load();
  }

  if (addImageInput) {
    addImageInput.addEventListener('change', () => {
      const file = addImageInput.files[0];
      if (!file || !addImgPreview || !addImgPlaceholder) return;
      addImgPreview.src = URL.createObjectURL(file);
      addImgPreview.classList.remove('hidden');
      addImgPlaceholder.classList.add('hidden');
    });
  }

  if (editImageInput) {
    editImageInput.addEventListener('change', () => {
      const file = editImageInput.files[0];
      if (!file || !editImgPreview || !editImgPlaceholder) return;
      editImgPreview.src = URL.createObjectURL(file);
      editImgPreview.classList.remove('hidden');
      editImgPlaceholder.classList.add('hidden');
    });
  }

  const addRecipeBtn = document.getElementById('add-recipe-row-btn');
  if (addRecipeBtn) {
    addRecipeBtn.addEventListener('click', () => addRecipeRow(addRecipeRowsEl, addLiveCostEl));
  }

  const editAddRecipeBtn = document.getElementById('edit-add-recipe-row-btn');
  if (editAddRecipeBtn) {
    editAddRecipeBtn.addEventListener('click', () => addRecipeRow(editRecipeRowsEl, editLiveCostEl));
  }

  const editCloseBtn = document.getElementById('edit-modal-close');
  if (editCloseBtn) editCloseBtn.addEventListener('click', closeModal);

  const editCancelBtn = document.getElementById('edit-modal-cancel');
  if (editCancelBtn) editCancelBtn.addEventListener('click', closeModal);

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeModal();
  });

  if (searchInput) searchInput.addEventListener('input', renderTable);

  if (addForm && addSubmitBtn) {
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = (addNameInput?.value || '').trim();
      const selling_price = Number(addPriceInput?.value) || 0;
      const wholesale_price = Number(addWholesaleInput?.value) || 0;
      if (!name) return;

      const { items, hasUnmatched } = collectRecipeItems(addRecipeRowsEl);
      if (hasUnmatched) {
        App.toast('Có nguyên liệu chưa khớp với danh sách Đơn giá lẻ. Vui lòng chọn đúng tên gợi ý.');
        return;
      }

      addSubmitBtn.disabled = true;
      addSubmitBtn.textContent = 'Đang lưu...';

      try {
        let image_url = '';
        if (addImageInput?.files?.[0]) {
          image_url = await uploadImage(addImageInput.files[0]);
        }

        const { data, error } = await db
          .from('products')
          .insert([{ name, selling_price, wholesale_price, image_url }])
          .select()
          .single();
        if (error) throw error;

        if (items.length > 0) {
          const rows = items.map((item) => ({ ...item, product_id: data.id }));
          const { error: pmErr } = await db.from('product_materials').insert(rows);
          if (pmErr) throw pmErr;
        }

        App.toast(`Đã thêm "${name}"`);
        resetAddForm();
        await load();
      } catch (err) {
        App.toast('Lỗi lưu sản phẩm: ' + err.message);
      } finally {
        addSubmitBtn.disabled = false;
        addSubmitBtn.textContent = 'Lưu sản phẩm';
      }
    });
  }

  if (editForm && editSubmitBtn) {
    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editingProductId) return;

      const name = (editNameInput?.value || '').trim();
      const selling_price = Number(editPriceInput?.value) || 0;
      const wholesale_price = Number(editWholesaleInput?.value) || 0;
      if (!name) return;

      const { items, hasUnmatched } = collectRecipeItems(editRecipeRowsEl);
      if (hasUnmatched) {
        App.toast('Có nguyên liệu chưa khớp với danh sách Đơn giá lẻ. Vui lòng chọn đúng tên gợi ý.');
        return;
      }

      editSubmitBtn.disabled = true;
      editSubmitBtn.textContent = 'Đang lưu...';

      try {
        let image_url = editingImageUrl;
        if (editImageInput?.files?.[0]) {
          image_url = await uploadImage(editImageInput.files[0]);
        }

        const { error } = await db
          .from('products')
          .update({ name, selling_price, wholesale_price, image_url })
          .eq('id', editingProductId);
        if (error) throw error;

        await db.from('product_materials').delete().eq('product_id', editingProductId);

        if (items.length > 0) {
          const rows = items.map((item) => ({ ...item, product_id: editingProductId }));
          const { error: pmErr } = await db.from('product_materials').insert(rows);
          if (pmErr) throw pmErr;
        }

        App.toast('Đã cập nhật sản phẩm');
        closeModal();
        await load();
      } catch (err) {
        App.toast('Lỗi cập nhật: ' + err.message);
      } finally {
        editSubmitBtn.disabled = false;
        editSubmitBtn.textContent = 'Lưu thay đổi';
      }
    });
  }

  return { load, startEdit, remove };
})();