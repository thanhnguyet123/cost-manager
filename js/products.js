window.ProductsPage = (() => {
  let materials = [];
  let products = [];
  let editingProductId = null;
  let currentImageUrl = '';

  const form = document.getElementById('product-form');
  const formTitle = document.getElementById('prod-form-title');
  const cancelEditBtn = document.getElementById('prod-cancel-edit');
  const submitBtn = document.getElementById('prod-submit-btn');
  const nameInput = document.getElementById('prod-name');
  const priceInput = document.getElementById('prod-selling-price');
  const wholesaleInput = document.getElementById('prod-wholesale-price');
  const imageInput = document.getElementById('prod-image');
  const imgPreview = document.getElementById('prod-img-preview');
  const imgPlaceholder = document.getElementById('prod-img-placeholder');
  const datalistEl = document.getElementById('material-costs-datalist');
  const recipeRowsEl = document.getElementById('recipe-rows');
  const liveCostEl = document.getElementById('prod-live-cost');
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

    renderDatalist();

    if (recipeRowsEl.children.length === 0) {
      addRecipeRow();
    } else {
      updateLiveCost();
    }

    renderTable();
  }

  function renderDatalist() {
    datalistEl.innerHTML = materials.map((m) =>
      `<option value="${App.escapeHtml(m.name)}">${App.formatVND(m.unit_cost)} / ${App.escapeHtml(m.unit || 'cái')}</option>`
    ).join('');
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

  function addRecipeRow(materialId = '', qty = 1) {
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

    row.querySelector('.recipe-input').addEventListener('input', updateLiveCost);
    row.querySelector('.recipe-qty').addEventListener('input', updateLiveCost);
    row.querySelector('.remove-row-btn').addEventListener('click', () => {
      row.remove();
      if (recipeRowsEl.children.length === 0) addRecipeRow();
      updateLiveCost();
    });

    recipeRowsEl.appendChild(row);
    updateLiveCost();
  }

  function updateLiveCost() {
    let total = 0;

    recipeRowsEl.querySelectorAll('.recipe-row').forEach((row) => {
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

  function calcProductCost(product, matMap) {
    return (product.product_materials || []).reduce((sum, pm) => {
      const m = matMap[pm.material_id];
      return sum + (m ? Number(m.unit_cost) * Number(pm.quantity) : 0);
    }, 0);
  }

  function renderTable() {
    const matMap = getMaterialMap();
    const keyword = searchInput.value.trim().toLowerCase();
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
        <tr>
          <td class="col-img">${thumbHtml}</td>
          <td><strong>${App.escapeHtml(p.name)}</strong></td>
          <td class="recipe-summary">${recipeText || 'Chưa có nguyên liệu'}</td>
          <td class="num">${App.formatVND(cost)}</td>
          <td class="num">${App.formatVND(sell)}</td>
          <td class="num muted">${App.formatVND(wholesale)}</td>
          <td class="num ${retailProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(retailProfit)}</td>
          <td class="num ${wholesaleProfit < 0 ? 'error-text' : 'accent-text'}">${App.formatVND(wholesaleProfit)}</td>
          <td class="col-actions">
            <button class="btn btn-ghost btn-sm" onclick="ProductsPage.startEdit('${p.id}')">Sửa</button>
            <button class="btn btn-danger btn-sm" onclick="ProductsPage.remove('${p.id}', '${App.escapeHtml(p.name)}')">Xóa</button>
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

  function resetForm() {
    editingProductId = null;
    currentImageUrl = '';
    form.reset();
    priceInput.value = '0';
    wholesaleInput.value = '0';
    formTitle.textContent = 'Thêm sản phẩm mới';
    submitBtn.textContent = 'Lưu sản phẩm';
    cancelEditBtn.classList.add('hidden');
    imgPreview.src = '';
    imgPreview.classList.add('hidden');
    imgPlaceholder.classList.remove('hidden');
    recipeRowsEl.innerHTML = '';
    addRecipeRow();
  }

  function startEdit(id) {
    const p = products.find((item) => item.id === id);
    if (!p) return;

    editingProductId = p.id;
    currentImageUrl = p.image_url || '';
    nameInput.value = p.name;
    priceInput.value = p.selling_price || 0;
    wholesaleInput.value = p.wholesale_price || 0;
    imageInput.value = '';
    formTitle.textContent = `Đang sửa: ${p.name}`;
    submitBtn.textContent = 'Cập nhật sản phẩm';
    cancelEditBtn.classList.remove('hidden');

    if (currentImageUrl) {
      imgPreview.src = currentImageUrl;
      imgPreview.classList.remove('hidden');
      imgPlaceholder.classList.add('hidden');
    } else {
      imgPreview.classList.add('hidden');
      imgPlaceholder.classList.remove('hidden');
    }

    recipeRowsEl.innerHTML = '';
    if (p.product_materials && p.product_materials.length > 0) {
      p.product_materials.forEach((pm) => addRecipeRow(pm.material_id, pm.quantity));
    } else {
      addRecipeRow();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function remove(id, name) {
    if (!confirm(`Xóa sản phẩm "${name}"? Toàn bộ lịch sử bán của sản phẩm này cũng sẽ bị xóa.`)) return;
    const { error } = await db.from('products').delete().eq('id', id);
    if (error) {
      App.toast('Lỗi xóa sản phẩm: ' + error.message);
      return;
    }
    if (editingProductId === id) resetForm();
    App.toast(`Đã xóa "${name}"`);
    await load();
  }

  imageInput.addEventListener('change', () => {
    const file = imageInput.files[0];
    if (!file) return;
    imgPreview.src = URL.createObjectURL(file);
    imgPreview.classList.remove('hidden');
    imgPlaceholder.classList.add('hidden');
  });

  document.getElementById('add-recipe-row-btn').addEventListener('click', () => addRecipeRow());
  cancelEditBtn.addEventListener('click', resetForm);
  searchInput.addEventListener('input', renderTable);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    const selling_price = Number(priceInput.value) || 0;
    const wholesale_price = Number(wholesaleInput.value) || 0;
    if (!name) return;

    const recipeItems = [];
    let hasUnmatched = false;

    recipeRowsEl.querySelectorAll('.recipe-row').forEach((row) => {
      const matName = row.querySelector('.recipe-input').value.trim();
      const quantity = Number(row.querySelector('.recipe-qty').value) || 0;
      if (!matName) return;
      const mat = findMaterialByName(matName);
      if (!mat) {
        hasUnmatched = true;
      } else if (quantity > 0) {
        recipeItems.push({ material_id: mat.id, quantity });
      }
    });

    if (hasUnmatched) {
      App.toast('Có nguyên liệu chưa khớp với danh sách Đơn giá lẻ. Vui lòng chọn đúng tên gợi ý.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang lưu...';

    try {
      let image_url = currentImageUrl;
      if (imageInput.files[0]) {
        image_url = await uploadImage(imageInput.files[0]);
      }

      let productId = editingProductId;
      if (editingProductId) {
        const { error } = await db
          .from('products')
          .update({ name, selling_price, wholesale_price, image_url })
          .eq('id', editingProductId);
        if (error) throw error;

        await db.from('product_materials').delete().eq('product_id', editingProductId);
      } else {
        const { data, error } = await db
          .from('products')
          .insert([{ name, selling_price, wholesale_price, image_url }])
          .select()
          .single();
        if (error) throw error;
        productId = data.id;
      }

      if (recipeItems.length > 0) {
        const rows = recipeItems.map((item) => ({ ...item, product_id: productId }));
        const { error } = await db.from('product_materials').insert(rows);
        if (error) throw error;
      }

      App.toast(editingProductId ? 'Đã cập nhật sản phẩm' : `Đã thêm "${name}"`);
      resetForm();
      await load();
    } catch (err) {
      App.toast('Lỗi lưu sản phẩm: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = editingProductId ? 'Cập nhật sản phẩm' : 'Lưu sản phẩm';
    }
  });

  return { load, startEdit, remove };
})();