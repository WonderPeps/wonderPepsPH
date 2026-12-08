(() => {
  const form = document.getElementById("infoMediaUploadForm");
  const list = document.getElementById("infoMediaAdminList");
  const status = document.getElementById("infoMediaUploadStatus");
  const filter = document.getElementById("infoMediaFilter");
  const uploadCategoryField = document.getElementById("protocolMediaCategoryField");
  const uploadCategory = document.getElementById("protocolMediaCategorySelect");
  const categoryForm = document.getElementById("protocolCategoryForm");
  const categoryList = document.getElementById("protocolCategoryList");
  const categoryStatus = document.getElementById("protocolCategoryStatus");
  const categoryFilterField = document.getElementById("protocolMediaAdminFilterField");
  const categoryFilter = document.getElementById("protocolMediaAdminFilter");
  if (!form || !list || typeof supabaseClient === "undefined") return;

  const BUCKET = "info-page-media";
  let allItems = [];
  let categories = [];
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  async function requireAdmin() {
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    if (authError || !user) throw new Error("Please sign in to the admin account.");
    const { data, error } = await supabaseClient.rpc("is_admin");
    if (error || data !== true) throw new Error("Admin access is required to manage COA and Protocol media.");
  }

  function renderList() {
    const selected = filter.value;
    const selectedCategory = categoryFilter.value;
    const items = allItems.filter((item) => {
      if (selected !== "all" && item.page_key !== selected) return false;
      if (item.page_key !== "protocol" || selectedCategory === "all") return true;
      return selectedCategory === "uncategorized"
        ? !item.category_id
        : String(item.category_id || "") === selectedCategory;
    });
    if (!items.length) {
      list.innerHTML = '<p class="tiny-note">No media uploaded yet for this selection.</p>';
      return;
    }
    list.innerHTML = items.map(item => `
      <article class="info-media-admin-row">
        <div class="info-media-admin-preview">
          ${item.media_type === "video"
            ? '<span aria-label="Video">▶ VIDEO</span>'
            : `<img src="${escapeHtml(item.media_url)}" alt="">`}
        </div>
        <div class="info-media-admin-meta">
          <strong>${escapeHtml(item.title)}</strong>
          <span>${item.page_key.toUpperCase()} · ${item.media_type}${item.page_key === "protocol"
            ? ` · ${escapeHtml(categories.find(category => String(category.id) === String(item.category_id))?.name || "Uncategorized")}`
            : ""}</span>
          ${item.page_key === "protocol" ? `
            <label class="info-media-category-control">Category
              <select data-media-category="${escapeHtml(item.id)}">
                <option value="">Uncategorized</option>
                ${categories.map(category => `<option value="${escapeHtml(category.id)}" ${String(item.category_id || "") === String(category.id) ? "selected" : ""}>${escapeHtml(category.name)}${category.is_visible ? "" : " (hidden)"}</option>`).join("")}
              </select>
            </label>` : ""}
        </div>
        <div class="info-media-admin-actions">
          <button class="secondary-button" type="button" data-edit-info-media="${escapeHtml(item.id)}">Edit</button>
          <button class="secondary-button danger" type="button" data-delete-info-media="${escapeHtml(item.id)}">Delete</button>
        </div>
      </article>`).join("");
  }

  async function loadItems() {
    const { data, error } = await supabaseClient
      .from("info_page_media")
      .select("id,page_key,title,media_url,media_type,storage_path,sort_order,created_at,category_id")
      .order("page_key", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw error;
    allItems = data || [];
    renderList();
  }

  function renderCategoryOptions() {
    const selectedUploadCategory = uploadCategory.value;
    uploadCategory.innerHTML = `<option value="">Uncategorized</option>${categories
      .map(category => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}${category.is_visible ? "" : " (hidden)"}</option>`)
      .join("")}`;
    if (categories.some(category => String(category.id) === selectedUploadCategory)) {
      uploadCategory.value = selectedUploadCategory;
    }

    const selectedFilterCategory = categoryFilter.value;
    categoryFilter.innerHTML = `<option value="all">All Protocol categories</option>
      <option value="uncategorized">Uncategorized</option>${categories
        .map(category => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}${category.is_visible ? "" : " (hidden)"}</option>`)
        .join("")}`;
    if (selectedFilterCategory === "all" || selectedFilterCategory === "uncategorized" ||
        categories.some(category => String(category.id) === selectedFilterCategory)) {
      categoryFilter.value = selectedFilterCategory;
    }
  }

  function renderCategories() {
    renderCategoryOptions();
    if (!categories.length) {
      categoryList.innerHTML = '<p class="tiny-note">No Protocol categories yet. Add one above.</p>';
      renderList();
      return;
    }
    categoryList.innerHTML = categories.map((category, index) => `
      <article class="protocol-category-row${category.is_visible ? "" : " is-hidden"}">
        <div class="protocol-category-meta">
          <strong>${escapeHtml(category.name)}</strong>
          <small>${category.is_visible ? "Visible to public visitors" : "Hidden from public visitors"}</small>
        </div>
        <div class="protocol-category-actions">
          <button class="secondary-button" type="button" data-category-rename="${escapeHtml(category.id)}">Rename</button>
          <button class="secondary-button" type="button" data-category-move="${escapeHtml(category.id)}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="Move ${escapeHtml(category.name)} up">↑</button>
          <button class="secondary-button" type="button" data-category-move="${escapeHtml(category.id)}" data-direction="1" ${index === categories.length - 1 ? "disabled" : ""} aria-label="Move ${escapeHtml(category.name)} down">↓</button>
          <button class="secondary-button" type="button" data-category-toggle="${escapeHtml(category.id)}">${category.is_visible ? "Hide" : "Enable"}</button>
          <button class="secondary-button danger" type="button" data-category-delete="${escapeHtml(category.id)}">Delete</button>
        </div>
      </article>`).join("");
    renderList();
  }

  async function loadCategories() {
    const { data, error } = await supabaseClient
      .from("protocol_media_categories")
      .select("id,name,sort_order,is_visible")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) throw error;
    categories = data || [];
    renderCategories();
  }

  function updateCategoryField() {
    const isProtocol = form.elements.page_key.value === "protocol";
    uploadCategoryField.hidden = !isProtocol;
    categoryFilterField.hidden = filter.value !== "protocol";
    if (filter.value !== "protocol") categoryFilter.value = "all";
    if (!isProtocol) uploadCategory.value = "";
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const data = new FormData(form);
    const file = data.get("media_file");
    const pageKey = data.get("page_key");
    const title = String(data.get("title") || "").trim();
    if (!(file instanceof File) || !file.size) {
      status.textContent = "Choose an image or video first.";
      return;
    }
    const isVideo = file.type.startsWith("video/");
    if (!file.type.startsWith("image/") && !isVideo) {
      status.textContent = "Please choose a supported image or video file.";
      return;
    }
    if (file.size > (isVideo ? 100 : 20) * 1024 * 1024) {
      status.textContent = `This ${isVideo ? "video" : "image"} is too large. Maximum size: ${isVideo ? "100 MB" : "20 MB"}.`;
      return;
    }
    submit.disabled = true;
    status.textContent = "Uploading media…";
    let storagePath = "";
    try {
      await requireAdmin();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90);
      storagePath = `${pageKey}/${Date.now()}-${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}-${safeName}`;
      const { error: uploadError } = await supabaseClient.storage.from(BUCKET).upload(storagePath, file, {
        cacheControl: "3600", upsert: false, contentType: file.type
      });
      if (uploadError) throw uploadError;
      const { data: publicData } = supabaseClient.storage.from(BUCKET).getPublicUrl(storagePath);
      const mediaRow = {
        page_key: pageKey, title, media_url: publicData.publicUrl,
        media_type: isVideo ? "video" : "image", storage_path: storagePath
      };
      if (pageKey === "protocol") mediaRow.category_id = uploadCategory.value || null;
      const { error: insertError } = await supabaseClient.from("info_page_media").insert(mediaRow);
      if (insertError) {
        await supabaseClient.storage.from(BUCKET).remove([storagePath]);
        throw insertError;
      }
      form.reset();
      // Clear the mobile local-file preview after a successful upload.
      // The uploaded item remains available in the saved-media gallery below.
      const mediaInput = form.querySelector('input[type="file"][name="media_file"]');
      if (mediaInput) mediaInput.dispatchEvent(new Event("change", { bubbles: true }));
      updateCategoryField();
      status.textContent = "Media uploaded successfully.";
      await loadItems();
    } catch (error) {
      console.error("COA / Protocol media upload failed:", error);
      status.textContent = error.message || "Upload failed. Check the Supabase setup and try again.";
    } finally {
      submit.disabled = false;
    }
  });

  form.elements.page_key.addEventListener("change", updateCategoryField);
  filter.addEventListener("change", () => {
    updateCategoryField();
    renderList();
  });
  categoryFilter.addEventListener("change", renderList);

  categoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const nameInput = categoryForm.elements.name;
    const name = String(nameInput.value || "").trim();
    if (!name || name.length > 60) {
      categoryStatus.textContent = "Enter a category name between 1 and 60 characters.";
      return;
    }
    const submit = categoryForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    categoryStatus.textContent = "Adding category…";
    try {
      await requireAdmin();
      const nextOrder = categories.reduce((max, category) =>
        Math.max(max, Number(category.sort_order) || 0), 0) + 10;
      const { error } = await supabaseClient.from("protocol_media_categories")
        .insert({ name, sort_order: nextOrder, is_visible: true });
      if (error) throw error;
      categoryForm.reset();
      await loadCategories();
      categoryStatus.textContent = "Category added.";
    } catch (error) {
      console.error("Could not add Protocol category:", error);
      categoryStatus.textContent = error.message || "Could not add this category.";
    } finally {
      submit.disabled = false;
    }
  });

  categoryList.addEventListener("click", async (event) => {
    const renameButton = event.target.closest("[data-category-rename]");
    const moveButton = event.target.closest("[data-category-move]");
    const toggleButton = event.target.closest("[data-category-toggle]");
    const deleteButton = event.target.closest("[data-category-delete]");
    const button = renameButton || moveButton || toggleButton || deleteButton;
    if (!button) return;

    const categoryId = button.dataset.categoryRename || button.dataset.categoryMove ||
      button.dataset.categoryToggle || button.dataset.categoryDelete;
    const category = categories.find(item => String(item.id) === categoryId);
    if (!category) return;

    if (renameButton) {
      const proposed = prompt("Rename Protocol category:", category.name);
      if (proposed === null) return;
      const name = proposed.trim();
      if (!name || name.length > 60) {
        categoryStatus.textContent = "Enter a category name between 1 and 60 characters.";
        return;
      }
      button.disabled = true;
      categoryStatus.textContent = "Saving category name…";
      try {
        await requireAdmin();
        const { error } = await supabaseClient.from("protocol_media_categories")
          .update({ name }).eq("id", category.id);
        if (error) throw error;
        await loadCategories();
        categoryStatus.textContent = "Category renamed.";
      } catch (error) {
        console.error("Could not rename Protocol category:", error);
        categoryStatus.textContent = error.message || "Could not rename this category.";
      } finally {
        button.disabled = false;
      }
      return;
    }

    if (moveButton) {
      const index = categories.findIndex(item => String(item.id) === categoryId);
      const nextIndex = index + Number(moveButton.dataset.direction);
      if (nextIndex < 0 || nextIndex >= categories.length) return;
      const reordered = [...categories];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      button.disabled = true;
      categoryStatus.textContent = "Saving category order…";
      try {
        await requireAdmin();
        for (const [position, item] of reordered.entries()) {
          const { error } = await supabaseClient.from("protocol_media_categories")
            .update({ sort_order: (position + 1) * 10 }).eq("id", item.id);
          if (error) throw error;
        }
        await loadCategories();
        categoryStatus.textContent = "Category order updated.";
      } catch (error) {
        console.error("Could not reorder Protocol categories:", error);
        categoryStatus.textContent = error.message || "Could not reorder categories.";
        try { await loadCategories(); } catch (reloadError) {
          console.error("Could not refresh Protocol categories after reorder failure:", reloadError);
        }
      } finally {
        button.disabled = false;
      }
      return;
    }

    if (toggleButton) {
      button.disabled = true;
      categoryStatus.textContent = "Updating category visibility…";
      try {
        await requireAdmin();
        const { error } = await supabaseClient.from("protocol_media_categories")
          .update({ is_visible: !category.is_visible }).eq("id", category.id);
        if (error) throw error;
        await loadCategories();
        categoryStatus.textContent = category.is_visible ? "Category hidden from visitors." : "Category enabled for visitors.";
      } catch (error) {
        console.error("Could not update Protocol category visibility:", error);
        categoryStatus.textContent = error.message || "Could not update category visibility.";
      } finally {
        button.disabled = false;
      }
      return;
    }

    if (!confirm(`Delete "${category.name}"? Existing Protocol media in this category will move to Uncategorized.`)) return;
    button.disabled = true;
    categoryStatus.textContent = "Moving media to Uncategorized and deleting category…";
    try {
      await requireAdmin();
      const { error: mediaError } = await supabaseClient.from("info_page_media")
        .update({ category_id: null })
        .eq("page_key", "protocol")
        .eq("category_id", category.id);
      if (mediaError) throw mediaError;
      const { error } = await supabaseClient.from("protocol_media_categories")
        .delete().eq("id", category.id);
      if (error) throw error;
      await Promise.all([loadCategories(), loadItems()]);
      categoryStatus.textContent = "Category deleted; its media is now Uncategorized.";
    } catch (error) {
      console.error("Could not delete Protocol category:", error);
      categoryStatus.textContent = error.message || "Could not delete this category.";
    } finally {
      button.disabled = false;
    }
  });

  list.addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit-info-media]");
    if (editButton) {
      const item = allItems.find(entry => entry.id === editButton.dataset.editInfoMedia);
      if (!item) return;
      const nextTitle = prompt("Edit media title:", item.title || "");
      if (nextTitle === null) return;
      const cleanTitle = nextTitle.trim();
      if (!cleanTitle) {
        status.textContent = "Please enter a title.";
        return;
      }
      const nextPage = prompt('Show this media on which page? Enter "coa" or "protocol":', item.page_key);
      if (nextPage === null) return;
      const cleanPage = nextPage.trim().toLowerCase();
      if (!["coa", "protocol"].includes(cleanPage)) {
        status.textContent = 'Page must be either "coa" or "protocol".';
        return;
      }
      editButton.disabled = true;
      try {
        await requireAdmin();
        const { error: updateError } = await supabaseClient
          .from("info_page_media")
          .update({
            title: cleanTitle,
            page_key: cleanPage,
            ...(cleanPage === "protocol" ? {} : { category_id: null })
          })
          .eq("id", item.id);
        if (updateError) throw updateError;
        await loadItems();
        status.textContent = "Media details updated.";
      } catch (error) {
        editButton.disabled = false;
        status.textContent = error.message || "Could not update this media.";
      }
      return;
    }

    const button = event.target.closest("[data-delete-info-media]");
    if (!button) return;
    const item = allItems.find(entry => entry.id === button.dataset.deleteInfoMedia);
    if (!item || !confirm(`Delete "${item.title}" from ${item.page_key.toUpperCase()}?`)) return;
    button.disabled = true;
    try {
      await requireAdmin();
      const { error: deleteError } = await supabaseClient.from("info_page_media").delete().eq("id", item.id);
      if (deleteError) throw deleteError;
      if (item.storage_path) {
        const { error: storageError } = await supabaseClient.storage.from(BUCKET).remove([item.storage_path]);
        if (storageError) console.warn("Media row deleted, but storage cleanup failed:", storageError.message);
      }
      await loadItems();
      status.textContent = "Media deleted.";
    } catch (error) {
      button.disabled = false;
      status.textContent = error.message || "Could not delete this media.";
    }
  });

  list.addEventListener("change", async (event) => {
    const categorySelect = event.target.closest("[data-media-category]");
    if (!categorySelect) return;
    const item = allItems.find(entry => String(entry.id) === categorySelect.dataset.mediaCategory);
    if (!item || item.page_key !== "protocol") return;
    categorySelect.disabled = true;
    try {
      await requireAdmin();
      const { error } = await supabaseClient.from("info_page_media")
        .update({ category_id: categorySelect.value || null })
        .eq("id", item.id);
      if (error) throw error;
      await loadItems();
      status.textContent = "Protocol media category updated.";
    } catch (error) {
      console.error("Could not change Protocol media category:", error);
      status.textContent = error.message || "Could not change this media category.";
      categorySelect.disabled = false;
    }
  });

  updateCategoryField();
  requireAdmin().then(async () => {
    await loadCategories();
    await loadItems();
  }).catch(error => {
    console.error("Could not initialize Protocol category management:", error);
    categoryList.innerHTML = `<p class="tiny-note">${escapeHtml(error.message)}</p>`;
    categoryStatus.textContent = error.message || "Protocol categories could not be loaded.";
    list.innerHTML = `<p class="tiny-note">${escapeHtml(error.message)}</p>`;
  });
})();
