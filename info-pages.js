(() => {
  const pageKey = document.body.dataset.infoPage;
  const grid = document.getElementById("infoMediaGrid");
  const input = document.getElementById("infoSearchInput");
  const form = document.getElementById("infoSearchForm");
  const hint = document.getElementById("infoSearchHint");
  const categoryPills = document.getElementById("protocolCategoryPills");
  if (!pageKey || !grid || typeof supabaseClient === "undefined") return;

  let mediaItems = [];
  let categories = [];
  let selectedCategoryId = "all";
  let categoryLoadError = "";
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  const lightbox = document.createElement("dialog");
  lightbox.className = "info-lightbox";
  lightbox.setAttribute("aria-label", "Expanded media viewer");
  lightbox.innerHTML = `
    <div class="info-lightbox-header">
      <span class="info-lightbox-brand">WonderPeps</span>
      <button class="info-lightbox-close" type="button" aria-label="Close expanded media">×</button>
    </div>
    <div class="info-lightbox-content"></div>
    <h2 class="info-lightbox-title"></h2>`;
  document.body.appendChild(lightbox);
  const lightboxContent = lightbox.querySelector(".info-lightbox-content");
  const lightboxTitle = lightbox.querySelector(".info-lightbox-title");

  function closeLightbox() {
    if (lightbox.open) lightbox.close();
    lightboxContent.replaceChildren();
    lightboxTitle.textContent = "";
  }
  lightbox.querySelector(".info-lightbox-close").addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", (event) => {
    if (event.target === lightbox) closeLightbox();
  });
  lightbox.addEventListener("close", () => {
    lightboxContent.replaceChildren();
    lightboxTitle.textContent = "";
  });

  function openMedia(url, type, title) {
    const media = document.createElement(type === "video" ? "video" : "img");
    media.src = url;
    media.alt = title || pageKey.toUpperCase();
    if (type === "video") {
      media.controls = true;
      media.playsInline = true;
      media.autoplay = true;
    }
    lightboxContent.replaceChildren(media);
    lightboxTitle.textContent = title || pageKey.toUpperCase();
    if (!lightbox.open) lightbox.showModal();
  }

  function render(items) {
    if (!items.length) {
      const searching = Boolean(input.value.trim());
      grid.innerHTML = `<div class="info-empty">
        <span class="info-empty-heart" aria-hidden="true">♡</span>
        <strong>${searching || selectedCategoryId !== "all" ? "No matching items found." : `No ${pageKey} content has been added yet.`}</strong>
        <span>${searching || selectedCategoryId !== "all" ? "Try another search or category." : "When media is added, you can find it here."}</span>
      </div>`;
      return;
    }
    grid.innerHTML = items.map((item) => {
      const title = escapeHtml(item.title || pageKey.toUpperCase());
      const url = escapeHtml(item.media_url);
      const media = item.media_type === "video"
        ? `<video src="${url}" controls playsinline preload="metadata"></video>
           <button class="info-media-expand" type="button" data-expand-media="${url}" data-media-type="video" data-media-title="${title}">Expand video</button>`
        : `<button class="info-media-open" type="button" data-expand-media="${url}" data-media-type="image" data-media-title="${title}" aria-label="Expand ${title}">
             <img src="${url}" alt="${title}" loading="lazy">
           </button>`;
      return `<article class="info-media-card">${media}<h2 class="info-media-title">${title}</h2></article>`;
    }).join("");
  }

  function applySearch() {
    const query = input.value.trim().toLowerCase();
    const filtered = mediaItems.filter((item) => {
      const matchesQuery = String(item.title || "").toLowerCase().includes(query);
      const matchesCategory = selectedCategoryId === "all" ||
        String(item.category_id || "") === selectedCategoryId;
      return matchesQuery && matchesCategory;
    });
    render(filtered);
    if (categoryLoadError) {
      hint.textContent = categoryLoadError;
    } else if (query || selectedCategoryId !== "all") {
      hint.textContent = `${filtered.length} result${filtered.length === 1 ? "" : "s"} found.`;
    } else {
      hint.textContent = `Browse the ${pageKey} collection.`;
    }
  }

  function renderCategoryPills() {
    if (pageKey !== "protocol" || !categoryPills) return;
    categoryPills.innerHTML = [
      { id: "all", name: "All" },
      ...categories.map((category) => ({ id: String(category.id), name: category.name }))
    ].map((category) => `
      <button class="protocol-category-pill" type="button"
        data-protocol-category="${escapeHtml(category.id)}"
        aria-pressed="${selectedCategoryId === category.id}">
        ${escapeHtml(category.name)}
      </button>`).join("");
    categoryPills.hidden = false;
  }

  input.addEventListener("input", applySearch);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    applySearch();
  });
  categoryPills?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-protocol-category]");
    if (!button) return;
    selectedCategoryId = button.dataset.protocolCategory;
    categoryPills.querySelectorAll("[data-protocol-category]").forEach((pill) => {
      pill.setAttribute("aria-pressed", String(pill === button));
    });
    applySearch();
  });
  grid.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-expand-media]");
    if (!trigger) return;
    openMedia(
      trigger.dataset.expandMedia,
      trigger.dataset.mediaType,
      trigger.dataset.mediaTitle
    );
  });

  async function loadMedia() {
    const columns = pageKey === "protocol"
      ? "id,page_key,title,media_url,media_type,sort_order,created_at,category_id"
      : "id,page_key,title,media_url,media_type,sort_order,created_at";
    const { data, error } = await supabaseClient
      .from("info_page_media")
      .select(columns)
      .eq("page_key", pageKey)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Could not load page media:", error.message);
      grid.innerHTML = `<div class="info-empty"><strong>Media could not be loaded.</strong><span>Please try again later.</span></div>`;
      return;
    }
    mediaItems = data || [];
    applySearch();
  }

  async function loadCategories() {
    if (pageKey !== "protocol" || !categoryPills) return;
    const { data, error } = await supabaseClient
      .from("protocol_media_categories")
      .select("id,name,sort_order")
      .eq("is_visible", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    if (error) {
      console.error("Could not load Protocol categories:", error.message);
      categoryLoadError = "Categories could not be loaded. Showing all available media.";
      categories = [];
    } else {
      categories = data || [];
    }
    renderCategoryPills();
    applySearch();
  }

  Promise.all([loadCategories(), loadMedia()]);
})();
