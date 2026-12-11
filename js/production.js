window.ProductionPage = (() => {
  let unpaidSales = [];
  let filterMode = 'all'; // 'all' | 'pending' | 'done'

  const legacyTbody = document.getElementById('production-tbody');
  const hostEl = document.getElementById('production-list-container')
    || (legacyTbody ? (legacyTbody.closest('.table-wrap') || legacyTbody) : null);

  const searchInput = document.getElementById('prod-q-search');
  const filterEl = document.getElementById('prod-q-filter');

  const pendingTypesEl = document.getElementById('prod-q-pending-types');
  const pendingQtyEl = document.getElementById('prod-q-pending-qty');
  const doneQtyEl = document.getElementById('prod-q-done-qty');
  const totalQtyEl = document.getElementById('prod-q-total-qty');

  function formatDateVN(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-');
    return d && m && y ? `${d}/${m}/${y}` : isoDate;
  }

  async function load() {
    if (!hostEl) return;

    const { data, error } = await db
      .from('sales')
      .select('id, product_id, customer_name, customer_contact, quantity_sold, sold_at, note, is_paid, is_done, products(name, image_url)')
      .or('is_paid.eq.false,is_paid.is.null')
      .order('sold_at', { ascending: true })
      .order('id', { ascending: true });

    if (error) {
      App.toast('Lỗi tải danh sách cần làm: ' + error.message);
      return;
    }

    unpaidSales = data || [];
    render();
  }

  function buildProductGroups() {
    const productMap = new Map();

    unpaidSales.forEach((s) => {
      const prodKey = s.product_id || 'deleted';
      const prodName = s.products?.name || '(Sản phẩm đã xóa)';
      const imageUrl = s.products?.image_url || '';
      const qty = Number(s.quantity_sold) || 0;
      const isDone = s.is_done === true;

      if (!productMap.has(prodKey)) {
        productMap.set(prodKey, {
          key: prodKey,
          name: prodName,
          imageUrl,
          pendingQty: 0,
          doneQty: 0,
          totalQty: 0,
          allIds: [],
          customerEntries: []
        });
      }

      const prodGroup = productMap.get(prodKey);
      prodGroup.allIds.push(s.id);
      prodGroup.totalQty += qty;
      if (isDone) prodGroup.doneQty += qty;
      else prodGroup.pendingQty += qty;

      const rawName = (s.customer_name || '').trim();
      const rawContact = (s.customer_contact || '').trim();
      const displayName = rawName || 'Khách lẻ (không tên)';

      prodGroup.customerEntries.push({
        id: s.id,
        customerName: displayName,
        customerContact: rawContact,
        soldAt: s.sold_at || '',
        qty,
        note: (s.note || '').trim(),
        isDone
      });
    });

    return Array.from(productMap.values()).map((g) => {
      const doneCount = g.customerEntries.filter((e) => e.isDone).length;
      const isAllDone = g.customerEntries.length > 0 && doneCount === g.customerEntries.length;
      const isPartial = doneCount > 0 && !isAllDone;
      return { ...g, doneCount, isAllDone, isPartial };
    });
  }

  function render() {
    if (!hostEl) return;

    hostEl.classList.remove('card', 'table-wrap');
    hostEl.classList.add('sales-group-list');

    const allProducts = buildProductGroups();

    // Cập nhật 4 thẻ KPI tổng
    const pendingTypes = allProducts.filter((p) => !p.isAllDone).length;
    const totalPendingQty = allProducts.reduce((sum, p) => sum + p.pendingQty, 0);
    const totalDoneQty = allProducts.reduce((sum, p) => sum + p.doneQty, 0);
    const grandTotalQty = totalPendingQty + totalDoneQty;

    if (pendingTypesEl) pendingTypesEl.textContent = App.formatNumber(pendingTypes);
    if (pendingQtyEl) pendingQtyEl.textContent = App.formatNumber(totalPendingQty);
    if (doneQtyEl) doneQtyEl.textContent = App.formatNumber(totalDoneQty);
    if (totalQtyEl) totalQtyEl.textContent = App.formatNumber(grandTotalQty);

    const keyword = (searchInput?.value || '').trim().toLowerCase();

    const filteredProducts = allProducts
      .filter((prod) => {
        if (filterMode === 'pending' && prod.isAllDone) return false;
        if (filterMode === 'done' && !prod.isAllDone) return false;
        return true;
      })
      .map((prod) => {
        const matchedEntries = prod.customerEntries.filter((entry) => {
          if (!keyword) return true;
          return (
            prod.name.toLowerCase().includes(keyword) ||
            entry.customerName.toLowerCase().includes(keyword) ||
            entry.customerContact.toLowerCase().includes(keyword) ||
            entry.note.toLowerCase().includes(keyword)
          );
        });
        return { ...prod, visibleEntries: matchedEntries };
      })
      .filter((prod) => prod.visibleEntries.length > 0)
      // Sắp xếp cố định theo Tổng SL đặt và Tên SP -> tick hoàn thành sẽ KHÔNG bị nhảy ô
      .sort((a, b) => b.totalQty - a.totalQty || a.name.localeCompare(b.name, 'vi'));

    if (filteredProducts.length === 0) {
      const emptyMsg = filterMode === 'done'
        ? 'Chưa có sản phẩm nào đã hoàn thành.'
        : 'Tuyệt vời! Hiện không còn sản phẩm nào cần làm.';
      hostEl.innerHTML = `<div class="card empty-cell">${emptyMsg}</div>`;
      return;
    }

    hostEl.innerHTML = filteredProducts.map((prod) => {
      const allIdsCsv = prod.allIds.join(',');
      const thumbHtml = prod.imageUrl
        ? `<img src="${App.escapeHtml(prod.imageUrl)}" class="thumb" alt="">`
        : '<div class="thumb-empty">Trống</div>';

      const rowsHtml = prod.visibleEntries.map((entry) => {
        const contactBadge = entry.customerContact
          ? `<span class="badge" style="margin-left:6px;">${App.escapeHtml(entry.customerContact)}</span>`
          : '';

        return `
          <tr class="prod-customer-row ${entry.isDone ? 'prod-row-done' : ''}">
            <td class="col-check">
              <input
                type="checkbox"
                class="shopee-check"
                ${entry.isDone ? 'checked' : ''}
                onchange="ProductionPage.toggleDone('${entry.id}', this.checked)"
                title="${entry.isDone ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu khách này đã xong'}"
              >
            </td>
            <td>
              <strong class="prod-cust-name">${App.escapeHtml(entry.customerName)}</strong>${contactBadge}
            </td>
            <td class="col-date">${formatDateVN(entry.soldAt)}</td>
            <td class="num col-qty" style="font-weight:600;">${App.formatNumber(entry.qty)}</td>
            <td class="muted">${App.escapeHtml(entry.note)}</td>
            <td class="col-actions">
              <span class="prod-status-pill ${entry.isDone ? 'is-done' : ''}">
                ${entry.isDone ? 'Đã xong' : 'Cần làm'}
              </span>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <div class="group-card prod-queue-card ${prod.isAllDone ? 'prod-card-done' : ''}">
          <div class="group-header">
            <div class="group-title-wrap prod-header-left">
              <input
                type="checkbox"
                class="shopee-check prod-master-check"
                data-indeterminate="${prod.isPartial ? 'true' : 'false'}"
                ${prod.isAllDone ? 'checked' : ''}
                onchange="ProductionPage.toggleProductAll('${allIdsCsv}', this.checked)"
                title="${prod.isAllDone ? 'Bỏ hoàn thành toàn bộ sản phẩm này' : 'Đánh dấu hoàn thành tất cả khách của sản phẩm này'}"
              >
              ${thumbHtml}
              <div>
                <div class="group-title">${App.escapeHtml(prod.name)}</div>
                <div class="muted" style="font-size:12px;">
                  Tổng đặt: <strong>${App.formatNumber(prod.totalQty)}</strong> ·
                  Đã xong: <strong>${App.formatNumber(prod.doneQty)}</strong>
                  (${prod.doneCount}/${prod.customerEntries.length} khách)
                </div>
              </div>
            </div>
            <div class="group-total num ${prod.isAllDone ? 'prod-total-done' : 'accent-text'}">
              ${prod.isAllDone
                ? `Đã hoàn thành (${App.formatNumber(prod.totalQty)})`
                : `Tổng SL cần làm: ${App.formatNumber(prod.pendingQty)}`}
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="col-check"></th>
                  <th>Khách hàng</th>
                  <th class="col-date">Ngày bán</th>
                  <th class="num col-qty">SL cần làm</th>
                  <th>Ghi chú</th>
                  <th class="col-actions">Trạng thái</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');

    // Kích hoạt dấu gạch ngang (-) cho ô tick tổng khi mới xong một phần
    hostEl.querySelectorAll('.prod-master-check[data-indeterminate="true"]').forEach((cb) => {
      cb.indeterminate = true;
    });
  }

  async function toggleDone(saleId, isDone) {
    if (!saleId) return;

    const { error } = await db
      .from('sales')
      .update({ is_done: isDone })
      .eq('id', saleId);

    if (error) {
      alert('Lỗi cập nhật trạng thái hoàn thành: ' + error.message);
      await load();
      return;
    }

    App.toast(isDone ? 'Đã đánh dấu hoàn thành cho khách' : 'Đã bỏ đánh dấu hoàn thành');
    await load();
  }

  async function toggleProductAll(idsCsv, isDone) {
    const ids = idsCsv.split(',').filter(Boolean);
    if (!ids.length) return;

    const { error } = await db
      .from('sales')
      .update({ is_done: isDone })
      .in('id', ids);

    if (error) {
      alert('Lỗi cập nhật trạng thái sản phẩm: ' + error.message);
      await load();
      return;
    }

    App.toast(isDone ? 'Đã hoàn thành toàn bộ sản phẩm này' : 'Đã bỏ tick toàn bộ sản phẩm này');
    await load();
  }

  if (searchInput) searchInput.addEventListener('input', render);

  if (filterEl) {
    filterEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-btn');
      if (!btn) return;
      filterMode = btn.dataset.filter;
      filterEl.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  }

  return { load, toggleDone, toggleProductAll };
})();