window.InventoryPage = (() => {
  let rawMaterials = [];
  let rawUnitCosts = [];
  let rawProducts = [];
  let rawSales = [];
  let lastComputedItems = [];

  let filterMode = 'least-used'; // 'least-used' | 'top-dead-money' | 'unused' | 'low-stock'

  // Danh sách nguyên liệu KHÔNG tính vào trang Tồn kho
  const EXCLUDED_KEYWORDS = [
    'kẽm',
    'charm nhỏ hơn',
    'charm loại nhỏ hơn',
    'dây thừng',
    'bìa cứng',
    'bông tuyết nhũ',
    'bông tuyết thường',
    'pompom',
    'ribbon noel',
    'ribbon thường'
  ];

  const tbody = document.getElementById('inventory-tbody');
  const searchInput = document.getElementById('inv-search');
  const statusEl = document.getElementById('inv-status');
  const filterSwitcherEl = document.getElementById('inv-filter-switcher');
  const alertBoxEl = document.getElementById('inv-dead-alert');

  const totalImportedEl = document.getElementById('inv-total-imported');
  const totalStockValueEl = document.getElementById('inv-total-stock-value');
  const deadCapitalEl = document.getElementById('inv-dead-capital');
  const unusedCountEl = document.getElementById('inv-unused-count');

  function isExcludedMaterial(name) {
    const clean = (name || '').trim().toLowerCase();
    if (!clean) return true;
    if (clean === 'mắt' || /^mắt(\s|\(|$)/.test(clean)) return true;
    return EXCLUDED_KEYWORDS.some((kw) => clean.includes(kw));
  }

  function roundQty(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = String(isoDate).split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

  async function load() {
    if (!tbody) return;

    const [matRes, costRes, prodRes, saleRes] = await Promise.all([
      db.from('materials').select('id, name, unit, unit_price, purchased_qty, imported_at'),
      db.from('material_costs').select('id, name, unit, unit_cost, sample_used_qty'),
      db.from('products').select('id, name, product_materials(material_id, quantity)'),
      db.from('sales').select('id, product_id, quantity_sold, sold_at, is_paid, is_done')
    ]);

    if (matRes.error || costRes.error || prodRes.error || saleRes.error) {
      const msg = matRes.error?.message || costRes.error?.message || prodRes.error?.message || saleRes.error?.message;
      tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">Lỗi tải dữ liệu tồn kho: ${App.escapeHtml(msg)}</td></tr>`;
      return;
    }

    rawMaterials = matRes.data || [];
    rawUnitCosts = costRes.data || [];
    rawProducts = prodRes.data || [];
    rawSales = saleRes.data || [];

    render();
  }

  function buildInventoryRows() {
    const invMap = new Map();

    function ensureItem(name) {
      const cleanName = (name || '').trim();
      const key = cleanName.toLowerCase();
      if (!cleanName || isExcludedMaterial(cleanName)) return null;

      if (!invMap.has(key)) {
        invMap.set(key, {
          key,
          name: cleanName,
          costId: null,
          importUnit: '',
          costUnit: '',
          purchasedQty: 0,
          purchasedMoney: 0,
          unitCostRef: 0,
          orderUsedQty: 0,  // Từ đơn đã tick Hoàn thành (Cần làm) hoặc Đã thanh toán (Doanh thu)
          sampleUsedQty: 0, // Từ ô chỉnh sửa Làm mẫu / hao hụt
          pendingQty: 0,    // Đơn mới đặt chưa làm (chỉ xem tham khảo, KHÔNG trừ kho)
          productIds: new Set(),
          lastUsedAt: '',
          lastImportedAt: ''
        });
      }
      return invMap.get(key);
    }

    // 1. Gom tổng SL & tổng tiền đã nhập từ tất cả các đợt
    rawMaterials.forEach((m) => {
      const item = ensureItem(m.name);
      if (!item) return;
      item.purchasedQty += Number(m.purchased_qty) || 0;
      item.purchasedMoney += Number(m.unit_price) || 0;
      if (!item.importUnit && m.unit) item.importUnit = m.unit.trim();
      if ((m.imported_at || '') > item.lastImportedAt) {
        item.lastImportedAt = m.imported_at || '';
      }
    });

    // 2. Map ID & số lượng làm mẫu từ bảng Đơn giá lẻ
    const costIdToKey = new Map();
    rawUnitCosts.forEach((c) => {
      if (isExcludedMaterial(c.name)) return;
      const item = ensureItem(c.name);
      if (!item) return;
      costIdToKey.set(c.id, item.key);
      item.costId = c.id;
      item.unitCostRef = Number(c.unit_cost) || 0;
      item.sampleUsedQty = Number(c.sample_used_qty) || 0;
      if (c.unit) item.costUnit = c.unit.trim();
    });

    // 3. Ghi nhận công thức sản phẩm
    const productRecipeMap = new Map();
    rawProducts.forEach((p) => {
      const recipe = p.product_materials || [];
      productRecipeMap.set(p.id, recipe);
      recipe.forEach((pm) => {
        const key = costIdToKey.get(pm.material_id);
        if (key && invMap.has(key)) {
          invMap.get(key).productIds.add(p.id);
        }
      });
    });

    // 4. Chỉ trừ kho với đơn đã hoàn thành (is_done) hoặc đã tính doanh thu (is_paid)
    rawSales.forEach((s) => {
      const qtySold = Number(s.quantity_sold) || 0;
      if (qtySold <= 0) return;

      const isCountedForStock = s.is_done === true || s.is_paid === true;
      const recipe = productRecipeMap.get(s.product_id) || [];

      recipe.forEach((pm) => {
        const key = costIdToKey.get(pm.material_id);
        if (!key || !invMap.has(key)) return;
        const need = (Number(pm.quantity) || 0) * qtySold;
        if (need <= 0) return;

        const item = invMap.get(key);
        if (isCountedForStock) {
          item.orderUsedQty += need;
          if ((s.sold_at || '') > item.lastUsedAt) {
            item.lastUsedAt = s.sold_at || '';
          }
        } else {
          item.pendingQty += need;
        }
      });
    });

    // 5. Tính tồn kho, tỷ lệ sử dụng và vốn đang tồn (bao gồm cả phần làm mẫu)
    return Array.from(invMap.values())
      .filter((item) => item.purchasedQty > 0 || item.purchasedMoney > 0 || item.orderUsedQty > 0 || item.sampleUsedQty !== 0)
      .map((item) => {
        const hasUnitMismatch = Boolean(
          item.importUnit &&
          item.costUnit &&
          item.importUnit.toLowerCase() !== item.costUnit.toLowerCase()
        );

        const useConvertedUnit = hasUnitMismatch && item.unitCostRef > 0 && item.purchasedMoney > 0;
        const effectivePurchasedQty = useConvertedUnit
          ? Math.round(item.purchasedMoney / item.unitCostRef)
          : item.purchasedQty;

        const orderUsedQty = roundQty(item.orderUsedQty);
        const sampleUsedQty = roundQty(item.sampleUsedQty);
        const totalUsedQty = roundQty(orderUsedQty + sampleUsedQty);
        const pendingQty = roundQty(item.pendingQty);
        const remainingQty = roundQty(effectivePurchasedQty - totalUsedQty);

        let stockValue = 0;
        let usageRate = 0;

        if (useConvertedUnit) {
          const usedMoney = totalUsedQty * item.unitCostRef;
          stockValue = Math.max(0, Math.round(item.purchasedMoney - usedMoney));
          usageRate = item.purchasedMoney > 0
            ? Math.max(0, Math.min(100, (usedMoney / item.purchasedMoney) * 100))
            : 0;
        } else {
          const avgUnitCost = item.purchasedQty > 0
            ? (item.purchasedMoney / item.purchasedQty)
            : item.unitCostRef;

          if (item.purchasedQty > 0) {
            stockValue = remainingQty > 0 ? Math.round(remainingQty * avgUnitCost) : 0;
            usageRate = Math.max(0, Math.min(100, (totalUsedQty / item.purchasedQty) * 100));
          } else if (item.purchasedMoney > 0 && totalUsedQty <= 0) {
            stockValue = Math.round(item.purchasedMoney);
            usageRate = 0;
          } else if (totalUsedQty > 0) {
            usageRate = 100;
          }
        }

        let statusCode = 'normal';
        let statusLabel = 'Bình thường';

        if (remainingQty < 0) {
          statusCode = 'negative';
          statusLabel = 'Âm kho / Thiếu nhập';
        } else if (totalUsedQty <= 0 && (item.purchasedQty > 0 || item.purchasedMoney > 0)) {
          statusCode = 'dead';
          statusLabel = 'Chưa dùng (Vốn chết)';
        } else if (usageRate < 25 && stockValue > 0) {
          statusCode = 'slow';
          statusLabel = 'Ít dùng';
        } else if (remainingQty === 0 || usageRate >= 80) {
          statusCode = 'low';
          statusLabel = remainingQty === 0 ? 'Đã dùng hết' : 'Sắp hết';
        }

        return {
          ...item,
          displayUnit: useConvertedUnit ? item.costUnit : (item.importUnit || item.costUnit || 'cái'),
          hasUnitMismatch,
          useConvertedUnit,
          effectivePurchasedQty: roundQty(effectivePurchasedQty),
          orderUsedQty,
          sampleUsedQty,
          totalUsedQty,
          pendingQty,
          remainingQty,
          stockValue,
          usageRate,
          productCount: item.productIds.size,
          statusCode,
          statusLabel
        };
      });
  }

  function renderDeadCapitalBanner(allItems) {
    if (!alertBoxEl) return;

    const topDead = allItems
      .filter((i) => (i.statusCode === 'dead' || i.statusCode === 'slow') && i.stockValue > 0)
      .sort((a, b) => b.stockValue - a.stockValue)
      .slice(0, 5);

    if (topDead.length === 0) {
      alertBoxEl.classList.add('hidden');
      return;
    }

    const chipsHtml = topDead.map((item) => `
      <div class="inv-dead-chip">
        <strong>${App.escapeHtml(item.name)}</strong>
        <span class="error-text num" style="font-weight:700;">${App.formatVND(item.stockValue)}</span>
        <span class="muted">(${item.usageRate.toFixed(0)}% đã dùng · tồn ${App.formatNumber(item.remainingQty)} ${App.escapeHtml(item.displayUnit)})</span>
      </div>
    `).join('');

    alertBoxEl.innerHTML = `
      <div class="inv-alert-title">Vốn đang kẹt nhiều nhất (Top ${topDead.length} nguyên liệu dùng dưới 25%):</div>
      <div class="inv-dead-chips">${chipsHtml}</div>
    `;
    alertBoxEl.classList.remove('hidden');
  }

  function render() {
    if (!tbody) return;

    const allItems = buildInventoryRows();
    lastComputedItems = allItems;

    // Cập nhật 4 thẻ KPI
    const totalImported = allItems.reduce((sum, i) => sum + i.purchasedMoney, 0);
    const totalStockValue = allItems.reduce((sum, i) => sum + i.stockValue, 0);
    const deadCapital = allItems
      .filter((i) => i.statusCode === 'dead' || i.statusCode === 'slow')
      .reduce((sum, i) => sum + i.stockValue, 0);
    const unusedCount = allItems.filter((i) => i.statusCode === 'dead').length;

    if (totalImportedEl) totalImportedEl.textContent = App.formatVND(totalImported);
    if (totalStockValueEl) totalStockValueEl.textContent = App.formatVND(totalStockValue);
    if (deadCapitalEl) deadCapitalEl.textContent = App.formatVND(deadCapital);
    if (unusedCountEl) unusedCountEl.textContent = `${App.formatNumber(unusedCount)} loại`;

    renderDeadCapitalBanner(allItems);

    const keyword = (searchInput?.value || '').trim().toLowerCase();

    let filtered = allItems.filter((item) => {
      if (filterMode === 'unused' && item.statusCode !== 'dead') return false;
      if (filterMode === 'low-stock' && item.statusCode !== 'low' && item.statusCode !== 'negative') return false;

      if (!keyword) return true;
      return (
        item.name.toLowerCase().includes(keyword) ||
        item.displayUnit.toLowerCase().includes(keyword) ||
        item.statusLabel.toLowerCase().includes(keyword)
      );
    });

    if (filterMode === 'top-dead-money' || filterMode === 'unused') {
      filtered.sort((a, b) => b.stockValue - a.stockValue || a.usageRate - b.usageRate);
    } else if (filterMode === 'low-stock') {
      filtered.sort((a, b) => a.remainingQty - b.remainingQty || b.usageRate - a.usageRate);
    } else {
      filtered.sort((a, b) => {
        const aHasStock = a.purchasedQty > 0 || a.purchasedMoney > 0 ? 0 : 1;
        const bHasStock = b.purchasedQty > 0 || b.purchasedMoney > 0 ? 0 : 1;
        if (aHasStock !== bHasStock) return aHasStock - bHasStock;
        if (Math.abs(a.usageRate - b.usageRate) > 0.01) return a.usageRate - b.usageRate;
        return b.stockValue - a.stockValue;
      });
    }

    if (statusEl && searchInput) {
      statusEl.textContent = searchInput.value.trim()
        ? `Hiển thị ${filtered.length}/${allItems.length} loại`
        : `${filtered.length} loại nguyên liệu`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">Không có nguyên liệu nào phù hợp bộ lọc này.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((item, idx) => {
      const rateRounded = Math.round(item.usageRate);
      const barClass = item.statusCode === 'dead'
        ? 'bar-dead'
        : item.statusCode === 'slow'
          ? 'bar-slow'
          : item.statusCode === 'low' || item.statusCode === 'negative'
            ? 'bar-high'
            : 'bar-normal';

      const metaParts = [];
      if (item.productCount > 0) {
        metaParts.push(`Dùng trong ${item.productCount} SP`);
      } else {
        metaParts.push('Chưa gắn vào SP nào');
      }
      if (item.lastUsedAt) {
        metaParts.push(`Dùng gần nhất: ${formatDateVN(item.lastUsedAt)}`);
      }

      const importedCellHtml = item.useConvertedUnit
        ? `
          <div>${App.formatNumber(item.purchasedQty)} ${App.escapeHtml(item.importUnit)}</div>
          <div class="muted" style="font-size:11.5px;">≈ ${App.formatNumber(item.effectivePurchasedQty)} ${App.escapeHtml(item.costUnit)} · ${App.formatVND(item.purchasedMoney)}</div>
        `
        : `
          <div>${App.formatNumber(item.purchasedQty)}</div>
          <div class="muted" style="font-size:11.5px;">${App.formatVND(item.purchasedMoney)}</div>
        `;

      const unitNoteHtml = item.useConvertedUnit
        ? `<div class="muted" style="font-size:11px;">quy đổi từ ${App.escapeHtml(item.importUnit)}</div>`
        : (item.hasUnitMismatch
            ? `<div class="inv-unit-warn" title="Nhập theo '${App.escapeHtml(item.importUnit)}', Tính Cost theo '${App.escapeHtml(item.costUnit)}'">⚠ ${App.escapeHtml(item.importUnit)} / ${App.escapeHtml(item.costUnit)}</div>`
            : '');

      const usedCellHtml = `
        <div>${App.formatNumber(item.orderUsedQty)}</div>
        ${item.pendingQty > 0 ? `<div class="muted" style="font-size:11px;" title="Thuộc đơn chưa tick hoàn thành trong Cần làm (chưa trừ kho)">Chờ làm: ${App.formatNumber(item.pendingQty)}</div>` : ''}
      `;

      const encodedKey = encodeURIComponent(item.key);
      const sampleVal = item.sampleUsedQty !== 0 ? item.sampleUsedQty : '';
      const rowClass = item.statusCode === 'dead' && item.stockValue > 0 ? 'inv-row-dead' : '';

      return `
        <tr class="${rowClass}">
          <td class="col-stt">${idx + 1}</td>
          <td>
            <strong>${App.escapeHtml(item.name)}</strong>
            <div class="muted" style="font-size:11.5px;">${metaParts.join(' · ')}</div>
          </td>
          <td class="col-unit">
            ${App.escapeHtml(item.displayUnit)}
            ${unitNoteHtml}
          </td>
          <td class="num col-qty">${importedCellHtml}</td>
          <td class="num col-qty">${usedCellHtml}</td>
          <td class="num col-qty">
            <input
              type="number"
              step="any"
              class="inv-sample-input num"
              value="${sampleVal}"
              placeholder="0"
              title="Nhập số lượng dùng làm mẫu/hao hụt (hoặc số âm để cộng thêm tồn), nhấn Enter để lưu"
              onkeydown="if(event.key==='Enter')this.blur()"
              onchange="InventoryPage.saveSampleUsed('${encodedKey}', this)"
            >
          </td>
          <td class="num col-qty" style="font-weight:700; ${item.remainingQty < 0 ? 'color:#DC2626;' : ''}">
            ${App.formatNumber(item.remainingQty)}
          </td>
          <td>
            <div class="inv-progress-wrap">
              <div class="inv-progress-track">
                <div class="inv-progress-fill ${barClass}" style="width:${rateRounded}%"></div>
              </div>
              <span class="num inv-progress-text">${rateRounded}%</span>
            </div>
          </td>
          <td class="num col-total" style="font-weight:700; ${item.statusCode === 'dead' && item.stockValue > 0 ? 'color:#DC2626;' : ''}">
            ${App.formatVND(item.stockValue)}
          </td>
          <td class="col-actions">
            <span class="inv-pill inv-pill-${item.statusCode}">${item.statusLabel}</span>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function saveSampleUsed(encodedKey, inputEl) {
    const key = decodeURIComponent(encodedKey);
    const item = lastComputedItems.find((i) => i.key === key);
    if (!item) return;

    const sampleQty = roundQty(inputEl.value);
    if (sampleQty === item.sampleUsedQty) return;

    inputEl.disabled = true;

    let error = null;
    if (item.costId) {
      const res = await db
        .from('material_costs')
        .update({
          sample_used_qty: sampleQty,
          updated_at: new Date().toISOString()
        })
        .eq('id', item.costId);
      error = res.error;
    } else {
      const avgUnitCost = item.purchasedQty > 0
        ? Math.round(item.purchasedMoney / item.purchasedQty)
        : Math.round(item.purchasedMoney);
      const res = await db
        .from('material_costs')
        .insert([{
          name: item.name,
          unit: item.displayUnit || 'cái',
          unit_cost: avgUnitCost,
          sample_used_qty: sampleQty,
          note: ''
        }]);
      error = res.error;
    }

    inputEl.disabled = false;

    if (error) {
      alert('Lỗi lưu số lượng làm mẫu: ' + error.message);
      await load();
      return;
    }

    App.toast(`Đã cập nhật "${item.name}" (Làm mẫu: ${App.formatNumber(sampleQty)})`);
    await load();
  }

  if (filterSwitcherEl) {
    filterSwitcherEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-btn');
      if (!btn) return;
      filterMode = btn.dataset.mode;
      filterSwitcherEl.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  }

  if (searchInput) searchInput.addEventListener('input', render);

  return { load, saveSampleUsed };
})();