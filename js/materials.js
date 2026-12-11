window.MaterialsPage = (() => {
  let materials = [];
  let viewMode = 'batch'; // 'batch' | 'material'
  let activeBatchName = null; // null khi đang ở chế độ tạo đợt mới chưa có dòng nào

  // Nguyên liệu cố định Đơn giá lẻ (không bị tính lại theo giá nhập)
  const FIXED_UNIT_COSTS = {
    'kẽm': 170
  };

  // Giao diện ngoài trang Nhập hàng
  const openNewBatchBtn = document.getElementById('open-new-batch-btn');
  const nameDatalistEl = document.getElementById('materials-name-datalist');
  const batchDatalistEl = document.getElementById('materials-batch-datalist');
  const containerEl = document.getElementById('materials-view-container');
  const searchInput = document.getElementById('mat-search');
  const viewSwitcherEl = document.getElementById('materials-view-switcher');
  const countEl = document.getElementById('mat-count');
  const totalEl = document.getElementById('mat-total-value');
  const statusEl = document.getElementById('mat-status');

  // Modal (tab) chi tiết đợt nhập
  const modal = document.getElementById('batch-detail-modal');
  const modalTitleEl = document.getElementById('batch-modal-title');
  const modalSummaryEl = document.getElementById('batch-modal-summary');
  const batchDeleteBtn = document.getElementById('batch-delete-btn');
  const modalCloseBtn = document.getElementById('batch-modal-close');

  const renameForm = document.getElementById('batch-rename-form');
  const editNameInput = document.getElementById('bm-edit-name');
  const editDateInput = document.getElementById('bm-edit-date');
  const renameSubmitBtn = document.getElementById('bm-rename-btn');

  const quickAddForm = document.getElementById('batch-quick-add-form');
  const qaNameInput = document.getElementById('bm-qa-name');
  const qaUnitInput = document.getElementById('bm-qa-unit');
  const qaPriceInput = document.getElementById('bm-qa-price');
  const qaQtyInput = document.getElementById('bm-qa-qty');
  const qaNoteInput = document.getElementById('bm-qa-note');
  const qaSubmitBtn = document.getElementById('bm-qa-submit-btn');

  const modalTbody = document.getElementById('batch-modal-tbody');

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = String(isoDate).split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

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

  function suggestNextBatchName() {
    let maxNum = 0;
    materials.forEach((m) => {
      const match = String(m.batch_name || '').match(/đợt\s*(\d+)/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return maxNum > 0 ? `Đợt ${maxNum + 1}` : 'Đợt 1';
  }

  function findKnownUnit(materialName) {
    const key = (materialName || '').trim().toLowerCase();
    if (!key) return '';
    const found = materials.find((m) => (m.name || '').trim().toLowerCase() === key);
    return found?.unit || '';
  }

  if (qaPriceInput) {
    qaPriceInput.addEventListener('input', () => handleMoneyInput(qaPriceInput));
  }
  if (qaNameInput && qaUnitInput) {
    qaNameInput.addEventListener('change', () => {
      const known = findKnownUnit(qaNameInput.value);
      if (known && (!qaUnitInput.value.trim() || qaUnitInput.value.trim() === 'cái')) {
        qaUnitInput.value = known;
      }
    });
  }

  async function load() {
    if (!containerEl) return;

    const { data, error } = await db
      .from('materials')
      .select('*')
      .order('imported_at', { ascending: false })
      .order('name', { ascending: true });

    if (error) {
      containerEl.classList.remove('card', 'table-wrap');
      containerEl.classList.add('sales-group-list');
      containerEl.innerHTML = `<div class="card empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(error.message)}</div>`;
      return;
    }

    materials = data || [];
    renderDatalists();
    render();

    if (modal && !modal.classList.contains('hidden')) {
      renderBatchModal();
    }
  }

  function renderDatalists() {
    if (nameDatalistEl) {
      const seenNames = new Set();
      const names = [];
      materials.forEach((m) => {
        const clean = (m.name || '').trim();
        const key = clean.toLowerCase();
        if (clean && !seenNames.has(key)) {
          seenNames.add(key);
          names.push(clean);
        }
      });
      names.sort((a, b) => a.localeCompare(b, 'vi'));
      nameDatalistEl.innerHTML = names
        .map((n) => `<option value="${App.escapeHtml(n)}"></option>`)
        .join('');
    }

    if (batchDatalistEl) {
      const seenBatches = new Set();
      const batches = [];
      materials.forEach((m) => {
        const clean = (m.batch_name || 'Đợt 1').trim() || 'Đợt 1';
        const key = clean.toLowerCase();
        if (!seenBatches.has(key)) {
          seenBatches.add(key);
          batches.push(clean);
        }
      });
      batches.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
      batchDatalistEl.innerHTML = batches
        .map((b) => `<option value="${App.escapeHtml(b)}"></option>`)
        .join('');
    }
  }

  function getFilteredMaterials() {
    const keyword = (searchInput?.value || '').trim().toLowerCase();
    if (!keyword) return materials;

    return materials.filter((m) => {
      const name = (m.name || '').toLowerCase();
      const batch = (m.batch_name || 'Đợt 1').toLowerCase();
      const note = (m.note || '').toLowerCase();
      const dateISO = (m.imported_at || '').toLowerCase();
      const dateVN = formatDateVN(m.imported_at).toLowerCase();
      return (
        name.includes(keyword) ||
        batch.includes(keyword) ||
        note.includes(keyword) ||
        dateISO.includes(keyword) ||
        dateVN.includes(keyword)
      );
    });
  }

  function render() {
    if (!containerEl) return;

    // Dùng layout danh sách thẻ (giống Bán hàng) để mỗi đợt là 1 thẻ riêng biệt
    containerEl.classList.remove('card', 'table-wrap');
    containerEl.classList.add('sales-group-list');

    const filtered = getFilteredMaterials();
    const totalValue = materials.reduce((sum, m) => sum + (Number(m.unit_price) || 0), 0);
    const totalBatches = new Set(
      materials.map((m) => ((m.batch_name || 'Đợt 1').trim() || 'Đợt 1').toLowerCase())
    ).size;

    if (countEl) countEl.textContent = `${totalBatches} đợt · ${App.formatNumber(materials.length)} mục`;
    if (totalEl) totalEl.textContent = App.formatVND(totalValue);
    if (statusEl && searchInput) {
      statusEl.textContent = searchInput.value.trim()
        ? `Hiển thị ${filtered.length}/${materials.length} mục`
        : '';
    }

    if (filtered.length === 0) {
      containerEl.innerHTML = '<div class="card empty-cell">Chưa có đợt nhập hàng nào. Bấm "+ Tạo đợt nhập mới" để bắt đầu.</div>';
      return;
    }

    if (viewMode === 'material') {
      renderByMaterial(filtered);
    } else {
      renderByBatchCards(filtered);
    }
  }

  // Hiển thị từng đợt thành thẻ riêng, bên trong liệt kê đầy đủ từng nguyên liệu như cũ
  function renderByBatchCards(list) {
    const batchMap = new Map();

    list.forEach((m) => {
      const batchLabel = (m.batch_name || 'Đợt 1').trim() || 'Đợt 1';
      const key = batchLabel.toLowerCase();

      if (!batchMap.has(key)) {
        batchMap.set(key, {
          name: batchLabel,
          items: [],
          totalMoney: 0,
          latestDate: m.imported_at || ''
        });
      }

      const g = batchMap.get(key);
      g.items.push(m);
      g.totalMoney += Number(m.unit_price) || 0;
      if ((m.imported_at || '') > g.latestDate) {
        g.latestDate = m.imported_at || '';
      }
    });

    const groups = Array.from(batchMap.values()).sort((a, b) => {
      if (a.latestDate !== b.latestDate) {
        return b.latestDate.localeCompare(a.latestDate);
      }
      return b.name.localeCompare(a.name, 'vi', { numeric: true });
    });

    containerEl.innerHTML = groups.map((g) => {
      const encodedBatch = encodeURIComponent(g.name);
      const uniqueDates = [...new Set(g.items.map((i) => i.imported_at).filter(Boolean))].sort();
      const dateBadgeText = uniqueDates.length === 1
        ? `Ngày ${formatDateVN(uniqueDates[0])}`
        : uniqueDates.length > 1
          ? `${formatDateVN(uniqueDates[0])} – ${formatDateVN(uniqueDates[uniqueDates.length - 1])}`
          : '';

      const sortedItems = [...g.items].sort((a, b) => a.name.localeCompare(b.name, 'vi'));

      const rowsHtml = sortedItems.map((m, idx) => {
        const price = Number(m.unit_price) || 0;
        const qty = Number(m.purchased_qty) || 0;
        const unitCostEst = qty > 0 ? Math.round(price / qty) : price;

        return `
          <tr class="clickable-row" onclick="MaterialsPage.openBatchModal('${encodedBatch}')" title="Bấm để mở tab chỉnh sửa đợt ${App.escapeHtml(g.name)}">
            <td class="col-stt">${idx + 1}</td>
            <td><strong>${App.escapeHtml(m.name)}</strong></td>
            <td class="col-unit">${App.escapeHtml(m.unit || 'cái')}</td>
            <td class="num col-total">${App.formatVND(price)}</td>
            <td class="num col-qty">${App.formatNumber(qty)}</td>
            <td class="num col-price muted">${App.formatVND(unitCostEst)}</td>
            <td class="muted">${App.escapeHtml(m.note || '')}</td>
          </tr>
        `;
      }).join('');

      return `
        <div class="group-card">
          <div class="group-header clickable-row" onclick="MaterialsPage.openBatchModal('${encodedBatch}')" title="Bấm vào đợt để mở tab thêm, sửa, xóa nguyên liệu">
            <div class="group-title-wrap">
              <span class="group-title clickable-name">${App.escapeHtml(g.name)}</span>
              ${dateBadgeText ? `<span class="badge">${dateBadgeText}</span>` : ''}
              <span class="badge">${g.items.length} mục</span>
            </div>
            <div class="group-total num accent-text">Tổng đợt: ${App.formatVND(g.totalMoney)}</div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="col-stt">STT</th>
                  <th>Tên nguyên liệu</th>
                  <th class="col-unit">Đơn vị</th>
                  <th class="num col-price">Thành tiền (VNĐ)</th>
                  <th class="num col-qty">SL mua</th>
                  <th class="num col-price">Đơn giá / 1 ĐV</th>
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

  function renderByMaterial(list) {
    const matMap = new Map();

    list.forEach((m) => {
      const cleanName = (m.name || '').trim();
      const key = cleanName.toLowerCase();

      if (!matMap.has(key)) {
        matMap.set(key, {
          name: cleanName,
          unit: m.unit || 'cái',
          totalMoney: 0,
          totalQty: 0,
          batches: new Set(),
          count: 0
        });
      }

      const g = matMap.get(key);
      g.totalMoney += Number(m.unit_price) || 0;
      g.totalQty += Number(m.purchased_qty) || 0;
      g.batches.add((m.batch_name || 'Đợt 1').trim() || 'Đợt 1');
      g.count += 1;
    });

    const rows = Array.from(matMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    const rowsHtml = rows.map((r, idx) => {
      const key = r.name.toLowerCase();
      const isFixed = Object.prototype.hasOwnProperty.call(FIXED_UNIT_COSTS, key);
      const displayUnitCost = isFixed
        ? FIXED_UNIT_COSTS[key]
        : (r.totalQty > 0 ? Math.round(r.totalMoney / r.totalQty) : Math.round(r.totalMoney));

      const batchBadges = Array.from(r.batches)
        .sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
        .map((bName) =>
          `<button type="button" class="badge batch-link-badge" onclick="MaterialsPage.openBatchModal('${encodeURIComponent(bName)}')">${App.escapeHtml(bName)}</button>`
        )
        .join(' ');

      return `
        <tr>
          <td class="col-stt">${idx + 1}</td>
          <td>
            <strong>${App.escapeHtml(r.name)}</strong>
            <div style="margin-top:4px; display:flex; gap:4px; flex-wrap:wrap;">${batchBadges}</div>
          </td>
          <td class="num col-qty">${r.batches.size} đợt (${r.count} lần)</td>
          <td class="col-unit">${App.escapeHtml(r.unit)}</td>
          <td class="num col-qty">${App.formatNumber(r.totalQty)}</td>
          <td class="num col-total">${App.formatVND(r.totalMoney)}</td>
          <td class="num col-price accent-text" style="font-weight:700;">
            ${App.formatVND(displayUnitCost)}${isFixed ? ' <span class="muted" style="font-weight:400; font-size:11.5px;">(cố định)</span>' : ''}
          </td>
        </tr>
      `;
    }).join('');

    containerEl.innerHTML = `
      <div class="card table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="col-stt">STT</th>
              <th>Tên nguyên liệu</th>
              <th class="num col-qty">Số đợt nhập</th>
              <th class="col-unit">Đơn vị</th>
              <th class="num col-qty">Tổng SL mua</th>
              <th class="num col-price">Tổng tiền đã nhập</th>
              <th class="num col-price">Đơn giá lẻ (BQ)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  // Đồng bộ Đơn giá lẻ bình quân sang bảng material_costs (giữ cố định các mục trong FIXED_UNIT_COSTS)
  async function syncUnitCostsForNames(namesIterable) {
    const uniqueNamesMap = new Map();
    for (const raw of namesIterable) {
      const clean = (raw || '').trim();
      if (clean) uniqueNamesMap.set(clean.toLowerCase(), clean);
    }
    if (uniqueNamesMap.size === 0) return;

    const { data: allCosts } = await db.from('material_costs').select('id, name');
    const existingByLower = new Map();
    (allCosts || []).forEach((c) => {
      existingByLower.set((c.name || '').trim().toLowerCase(), c.id);
    });

    for (const [lowerKey, displayName] of uniqueNamesMap.entries()) {
      const matchingRows = materials.filter(
        (m) => (m.name || '').trim().toLowerCase() === lowerKey
      );
      if (matchingRows.length === 0) continue;

      const isFixed = Object.prototype.hasOwnProperty.call(FIXED_UNIT_COSTS, lowerKey);
      const totalMoney = matchingRows.reduce((sum, m) => sum + (Number(m.unit_price) || 0), 0);
      const totalQty = matchingRows.reduce((sum, m) => sum + (Number(m.purchased_qty) || 0), 0);
      const unit = matchingRows[0].unit || 'cái';
      const finalUnitCost = isFixed
        ? FIXED_UNIT_COSTS[lowerKey]
        : (totalQty > 0 ? Math.round(totalMoney / totalQty) : Math.round(totalMoney));

      const existingId = existingByLower.get(lowerKey);
      if (existingId) {
        await db.from('material_costs').update({
          unit_cost: finalUnitCost,
          updated_at: new Date().toISOString()
        }).eq('id', existingId);
      } else {
        await db.from('material_costs').insert([{
          name: displayName,
          unit: isFixed && lowerKey === 'kẽm' ? 'cọng' : unit,
          unit_cost: finalUnitCost,
          note: ''
        }]);
      }
    }
  }

  function getBatchItems(batchName) {
    if (!batchName) return [];
    const target = batchName.trim().toLowerCase();
    return materials
      .filter((m) => ((m.batch_name || 'Đợt 1').trim() || 'Đợt 1').toLowerCase() === target)
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  function openNewBatchModal() {
    if (!modal) return;
    activeBatchName = null;
    if (editNameInput) editNameInput.value = suggestNextBatchName();
    if (editDateInput) editDateInput.value = getTodayISO();
    if (quickAddForm) quickAddForm.reset();
    if (qaUnitInput) qaUnitInput.value = 'cái';

    renderBatchModal();
    modal.classList.remove('hidden');
    qaNameInput?.focus();
  }

  function openBatchModal(encodedBatchName) {
    if (!modal) return;
    activeBatchName = decodeURIComponent(encodedBatchName);
    if (quickAddForm) quickAddForm.reset();
    if (qaUnitInput) qaUnitInput.value = 'cái';

    renderBatchModal();
    modal.classList.remove('hidden');
  }

  function closeBatchModal() {
    if (!modal) return;
    activeBatchName = null;
    modal.classList.add('hidden');
  }

  function renderBatchModal() {
    if (!modalTbody) return;

    const items = activeBatchName ? getBatchItems(activeBatchName) : [];

    if (!activeBatchName) {
      if (modalTitleEl) modalTitleEl.textContent = 'Tạo đợt nhập mới';
      if (modalSummaryEl) modalSummaryEl.textContent = 'Nhập nguyên liệu ở khung bên dưới để lưu đợt này';
      if (batchDeleteBtn) batchDeleteBtn.classList.add('hidden');
      if (renameSubmitBtn) renameSubmitBtn.disabled = true;
      modalTbody.innerHTML = '<tr><td colspan="8" class="empty-cell">Chưa có nguyên liệu nào. Hãy thêm dòng đầu tiên ở khung phía trên.</td></tr>';
      return;
    }

    if (batchDeleteBtn) batchDeleteBtn.classList.remove('hidden');
    if (renameSubmitBtn) renameSubmitBtn.disabled = false;

    const totalMoney = items.reduce((sum, i) => sum + (Number(i.unit_price) || 0), 0);
    const latestDate = items
      .map((i) => i.imported_at)
      .filter(Boolean)
      .sort()
      .reverse()[0] || getTodayISO();

    if (modalTitleEl) modalTitleEl.textContent = activeBatchName;
    if (modalSummaryEl) {
      modalSummaryEl.textContent = `${items.length} nguyên liệu · Ngày ${formatDateVN(latestDate)} · Tổng đợt: ${App.formatVND(totalMoney)}`;
    }
    if (editNameInput) editNameInput.value = activeBatchName;
    if (editDateInput) editDateInput.value = latestDate;

    if (items.length === 0) {
      modalTbody.innerHTML = '<tr><td colspan="8" class="empty-cell">Đợt này chưa có nguyên liệu nào.</td></tr>';
      return;
    }

    modalTbody.innerHTML = items.map((m, idx) => {
      const price = Number(m.unit_price) || 0;
      const qty = Number(m.purchased_qty) || 0;
      const unitCost = qty > 0 ? Math.round(price / qty) : price;

      return `
        <tr data-bm-row-id="${m.id}">
          <td class="col-stt">${idx + 1}</td>
          <td>
            <input type="text" class="table-input bm-name" list="materials-name-datalist" value="${App.escapeHtml(m.name)}">
          </td>
          <td>
            <input type="text" class="table-input bm-unit" value="${App.escapeHtml(m.unit || 'cái')}">
          </td>
          <td>
            <input type="text" inputmode="numeric" class="table-input num bm-price" value="${formatMoneyInput(price)}" placeholder="0"
              oninput="MaterialsPage.onModalPriceInput('${m.id}', this)">
          </td>
          <td>
            <input type="number" min="0" step="any" class="table-input num bm-qty" value="${qty || ''}" placeholder="0"
              oninput="MaterialsPage.updateModalRowUnitCost('${m.id}')">
          </td>
          <td class="num muted bm-unit-cost">${App.formatVND(unitCost)}</td>
          <td>
            <input type="text" class="table-input bm-note" value="${App.escapeHtml(m.note || '')}" placeholder="Ghi chú...">
          </td>
          <td>
            <div class="modal-row-actions">
              <button type="button" class="btn btn-primary btn-sm" onclick="MaterialsPage.saveModalRow('${m.id}')">Lưu</button>
              <button type="button" class="btn btn-danger btn-sm" onclick="MaterialsPage.removeModalRow('${m.id}', '${encodeURIComponent(m.name)}')" title="Xóa dòng">X</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function onModalPriceInput(id, inputEl) {
    handleMoneyInput(inputEl);
    updateModalRowUnitCost(id);
  }

  function updateModalRowUnitCost(id) {
    if (!modalTbody) return;
    const row = modalTbody.querySelector(`tr[data-bm-row-id="${id}"]`);
    if (!row) return;
    const price = parseMoneyInput(row.querySelector('.bm-price')?.value);
    const qty = Number(row.querySelector('.bm-qty')?.value) || 0;
    const unitCost = qty > 0 ? Math.round(price / qty) : price;
    const cell = row.querySelector('.bm-unit-cost');
    if (cell) cell.textContent = App.formatVND(unitCost);
  }

  // 1. Lưu tên đợt & ngày nhập cho toàn bộ nguyên liệu trong đợt
  if (renameForm) {
    renameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeBatchName) return;

      const items = getBatchItems(activeBatchName);
      if (!items.length) return;

      const newBatchName = (editNameInput?.value || '').trim();
      const newDate = editDateInput?.value || getTodayISO();
      if (!newBatchName) {
        App.toast('Tên đợt nhập không được để trống');
        return;
      }

      const ids = items.map((i) => i.id);
      const { error } = await db
        .from('materials')
        .update({
          batch_name: newBatchName,
          imported_at: newDate,
          updated_at: new Date().toISOString()
        })
        .in('id', ids);

      if (error) {
        alert('Lỗi cập nhật thông tin đợt: ' + error.message);
        return;
      }

      activeBatchName = newBatchName;
      App.toast(`Đã cập nhật "${newBatchName}" (${formatDateVN(newDate)})`);
      await load();
    });
  }

  // 2. Thêm nguyên liệu mới trực tiếp trong tab đợt nhập
  if (quickAddForm) {
    quickAddForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const batch_name = (editNameInput?.value || '').trim() || activeBatchName || 'Đợt 1';
      const imported_at = editDateInput?.value || getTodayISO();
      const name = (qaNameInput?.value || '').trim();
      const unit = (qaUnitInput?.value || '').trim() || 'cái';
      const unit_price = parseMoneyInput(qaPriceInput?.value);
      const purchased_qty = Number(qaQtyInput?.value) || 0;
      const note = (qaNoteInput?.value || '').trim();

      if (!name) {
        App.toast('Vui lòng nhập tên nguyên liệu');
        return;
      }

      if (qaSubmitBtn) {
        qaSubmitBtn.disabled = true;
        qaSubmitBtn.textContent = 'Đang thêm...';
      }

      const { error } = await db
        .from('materials')
        .insert([{ batch_name, imported_at, name, unit, unit_price, purchased_qty, note }]);

      if (qaSubmitBtn) {
        qaSubmitBtn.disabled = false;
        qaSubmitBtn.textContent = '+ Thêm';
      }

      if (error) {
        alert('Không thêm được nguyên liệu: ' + error.message);
        return;
      }

      activeBatchName = batch_name;
      if (qaNameInput) qaNameInput.value = '';
      if (qaUnitInput) qaUnitInput.value = 'cái';
      if (qaPriceInput) qaPriceInput.value = '';
      if (qaQtyInput) qaQtyInput.value = '';
      if (qaNoteInput) qaNoteInput.value = '';
      qaNameInput?.focus();

      await load();
      await syncUnitCostsForNames([name]);
      App.toast(`Đã thêm "${name}" vào ${batch_name}`);
    });
  }

  // 3. Lưu từng dòng nguyên liệu trong tab
  async function saveModalRow(id) {
    if (!modalTbody) return;
    const row = modalTbody.querySelector(`tr[data-bm-row-id="${id}"]`);
    if (!row) return;

    const oldItem = materials.find((m) => m.id === id);
    const oldName = oldItem ? oldItem.name : '';

    const payload = {
      name: (row.querySelector('.bm-name')?.value || '').trim(),
      unit: (row.querySelector('.bm-unit')?.value || '').trim() || 'cái',
      unit_price: parseMoneyInput(row.querySelector('.bm-price')?.value),
      purchased_qty: Number(row.querySelector('.bm-qty')?.value) || 0,
      note: (row.querySelector('.bm-note')?.value || '').trim(),
      updated_at: new Date().toISOString()
    };

    if (!payload.name) {
      App.toast('Tên nguyên liệu không được để trống');
      return;
    }

    const { error } = await db.from('materials').update(payload).eq('id', id);
    if (error) {
      alert('Lỗi cập nhật nguyên liệu: ' + error.message);
      return;
    }

    await load();
    const affected = [payload.name];
    if (oldName && oldName.trim().toLowerCase() !== payload.name.toLowerCase()) {
      affected.push(oldName);
    }
    await syncUnitCostsForNames(affected);
    App.toast(`Đã lưu "${payload.name}" và cập nhật Đơn giá lẻ`);
  }

  // 4. Xóa 1 dòng nguyên liệu trong tab
  async function removeModalRow(id, encodedName) {
    const name = decodeURIComponent(encodedName);
    if (!confirm(`Xóa "${name}" khỏi đợt "${activeBatchName}"?`)) return;

    const { error } = await db.from('materials').delete().eq('id', id);
    if (error) {
      alert('Lỗi xóa nguyên liệu: ' + error.message);
      return;
    }

    await load();
    await syncUnitCostsForNames([name]);
    App.toast(`Đã xóa "${name}"`);

    if (activeBatchName && getBatchItems(activeBatchName).length === 0) {
      closeBatchModal();
    }
  }

  // 5. Xóa toàn bộ 1 đợt nhập
  async function removeBatch(encodedBatchName) {
    const batchName = decodeURIComponent(encodedBatchName);
    const items = getBatchItems(batchName);
    if (!items.length) return;

    if (!confirm(`Xóa toàn bộ "${batchName}" (${items.length} nguyên liệu) khỏi Sổ nhập hàng?`)) return;

    const ids = items.map((i) => i.id);
    const affectedNames = items.map((i) => i.name);

    const { error } = await db.from('materials').delete().in('id', ids);
    if (error) {
      App.toast('Lỗi xóa đợt nhập: ' + error.message);
      return;
    }

    if (activeBatchName && activeBatchName.toLowerCase() === batchName.toLowerCase()) {
      closeBatchModal();
    }

    await load();
    await syncUnitCostsForNames(affectedNames);
    App.toast(`Đã xóa "${batchName}"`);
  }

  if (openNewBatchBtn) openNewBatchBtn.addEventListener('click', openNewBatchModal);
  if (batchDeleteBtn) {
    batchDeleteBtn.addEventListener('click', () => {
      if (activeBatchName) removeBatch(encodeURIComponent(activeBatchName));
    });
  }
  if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeBatchModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeBatchModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeBatchModal();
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
    openBatchModal,
    onModalPriceInput,
    updateModalRowUnitCost,
    saveModalRow,
    removeModalRow,
    removeBatch,
    getAll: () => materials
  };
})();