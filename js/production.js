window.ProductionPage = (() => {
    let unpaidSales = [];
    let filterMode = 'pending'; // 'pending' | 'done' | 'all'

    const tbody = document.getElementById('production-tbody');
    const searchInput = document.getElementById('prod-q-search');
    const filterEl = document.getElementById('prod-q-filter');

    const pendingTypesEl = document.getElementById('prod-q-pending-types');
    const pendingQtyEl = document.getElementById('prod-q-pending-qty');
    const doneQtyEl = document.getElementById('prod-q-done-qty');
    const totalQtyEl = document.getElementById('prod-q-total-qty');

    async function load() {
        if (!tbody) return;

        const { data, error } = await db
            .from('sales')
            .select('id, product_id, customer_name, quantity_sold, sold_at, is_paid, is_done, products(name, image_url)')
            .or('is_paid.eq.false,is_paid.is.null')
            .order('sold_at', { ascending: true });

        if (error) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Lỗi tải dữ liệu: ${App.escapeHtml(error.message)}</td></tr>`;
            return;
        }

        unpaidSales = data || [];
        render();
    }

    function buildGroups() {
        const map = new Map();

        unpaidSales.forEach((s) => {
            const key = s.product_id || 'deleted';
            const name = s.products?.name || '(Sản phẩm đã xóa)';
            const imageUrl = s.products?.image_url || '';
            const qty = Number(s.quantity_sold) || 0;
            const isDone = s.is_done === true;
            const custName = (s.customer_name || '').trim() || 'Khách lẻ';

            if (!map.has(key)) {
                map.set(key, {
                    key,
                    name,
                    imageUrl,
                    pendingQty: 0,
                    doneQty: 0,
                    totalQty: 0,
                    allIds: [],
                    customerMap: new Map()
                });
            }

            const g = map.get(key);
            g.allIds.push(s.id);
            g.totalQty += qty;
            if (isDone) g.doneQty += qty;
            else g.pendingQty += qty;

            g.customerMap.set(custName, (g.customerMap.get(custName) || 0) + qty);
        });

        return Array.from(map.values()).map((g) => {
            const customerSummary = Array.from(g.customerMap.entries())
                .map(([cName, cQty]) => `${cName} (${App.formatNumber(cQty)})`)
                .join(', ');

            return {
                ...g,
                isAllDone: g.pendingQty === 0 && g.totalQty > 0,
                customerSummary
            };
        });
    }

    function render() {
        if (!tbody) return;

        const allGroups = buildGroups();

        // Cập nhật 4 thẻ KPI tổng
        const pendingTypes = allGroups.filter((g) => g.pendingQty > 0).length;
        const totalPendingQty = allGroups.reduce((sum, g) => sum + g.pendingQty, 0);
        const totalDoneQty = allGroups.reduce((sum, g) => sum + g.doneQty, 0);
        const grandTotalQty = totalPendingQty + totalDoneQty;

        if (pendingTypesEl) pendingTypesEl.textContent = App.formatNumber(pendingTypes);
        if (pendingQtyEl) pendingQtyEl.textContent = App.formatNumber(totalPendingQty);
        if (doneQtyEl) doneQtyEl.textContent = App.formatNumber(totalDoneQty);
        if (totalQtyEl) totalQtyEl.textContent = App.formatNumber(grandTotalQty);

        // Lọc theo trạng thái & từ khóa tìm kiếm
        const keyword = (searchInput?.value || '').trim().toLowerCase();
        const filtered = allGroups
            .filter((g) => {
                if (filterMode === 'pending' && g.pendingQty === 0) return false;
                if (filterMode === 'done' && !g.isAllDone) return false;
                if (!keyword) return true;
                return (
                    g.name.toLowerCase().includes(keyword) ||
                    g.customerSummary.toLowerCase().includes(keyword)
                );
            })
            .sort((a, b) => b.pendingQty - a.pendingQty || b.totalQty - a.totalQty);

        if (filtered.length === 0) {
            const emptyMsg = filterMode === 'pending'
                ? 'Tuyệt vời! Bạn đã làm xong hết tất cả sản phẩm.'
                : 'Không có sản phẩm nào trong mục này.';
            tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">${emptyMsg}</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map((g) => {
            const idsCsv = g.allIds.join(',');
            const thumbHtml = g.imageUrl
                ? `<img src="${App.escapeHtml(g.imageUrl)}" class="thumb" alt="">`
                : '<div class="thumb-empty">Trống</div>';

            return `
        <tr>
          <td class="col-img">${thumbHtml}</td>
          <td><strong>${App.escapeHtml(g.name)}</strong></td>
          <td class="recipe-summary">${App.escapeHtml(g.customerSummary)}</td>
          <td class="num col-qty ${g.pendingQty > 0 ? 'accent-text' : 'muted'}" style="font-weight:700; font-size:15px;">
            ${App.formatNumber(g.pendingQty)}
          </td>
          <td class="num col-qty muted">${App.formatNumber(g.totalQty)}</td>
          <td class="col-actions">
            <label class="paid-toggle ${g.isAllDone ? 'is-paid' : ''}">
              <input type="checkbox" ${g.isAllDone ? 'checked' : ''} onchange="ProductionPage.toggleDone('${idsCsv}', this.checked)">
              ${g.isAllDone ? 'Đã hoàn thành' : 'Hoàn thành'}
            </label>
          </td>
        </tr>
      `;
        }).join('');
    }

    async function toggleDone(idsCsv, isDone) {
        const ids = idsCsv.split(',').filter(Boolean);
        if (!ids.length) return;

        const { error } = await db
            .from('sales')
            .update({ is_done: isDone })
            .in('id', ids);

        if (error) {
            alert('Lỗi cập nhật trạng thái hoàn thành: ' + error.message);
            await load();
            return;
        }

        App.toast(isDone ? 'Đã đánh dấu hoàn thành sản phẩm' : 'Đã chuyển lại sang Cần làm');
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

    return { load, toggleDone };
})();