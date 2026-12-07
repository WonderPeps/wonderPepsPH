(() => {
  "use strict";

  const root = document.getElementById("productOptionsAdmin");
  if (!root || typeof supabaseClient === "undefined") return;

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => new Intl.NumberFormat("en-PH", {
    style: "currency", currency: "PHP", maximumFractionDigits: 2
  }).format(Number(value || 0));
  const createRecordId = () => globalThis.crypto?.randomUUID?.() ||
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
      const random = Math.random() * 16 | 0;
      return (character === "x" ? random : (random & 3 | 8)).toString(16);
    });
  let products = [];
  let optionGroups = [];
  let optionChoices = [];
  let addons = [];
  let selectedGroupProducts = new Set();
  let selectedAddonProducts = new Set();
  let activeTab = "groups";
  let savingGroup = false;
  let savingAddon = false;

  root.innerHTML = `
    <div class="admin-section-header"><div><h2>Options &amp; Add-ons</h2><p class="tiny-note">Configure product choices and optional extras for customers.</p></div></div>
    <div class="options-admin-tabs" role="tablist">
      <button type="button" class="active" data-options-tab="groups" role="tab" aria-selected="true">Product Options</button>
      <button type="button" data-options-tab="addons" role="tab" aria-selected="false">Add-ons</button>
    </div>
    <p class="options-admin-status" role="status" aria-live="polite"></p>
    <section data-options-panel="groups">
      <div class="options-record-toolbar">
        <label class="options-record-search">Search option groups<input type="search" data-group-search placeholder="Search by name, choice, or product"></label>
        <button type="button" class="primary-button" data-new-group>＋ New group</button>
      </div>
      <div class="options-admin-list" data-option-group-list><p class="empty">Loading option groups…</p></div>
      <dialog id="optionGroupDialog" class="options-admin-dialog">
        <form id="optionGroupForm" class="admin-form options-admin-form">
          <div class="options-form-heading"><div><p class="eyebrow">Product Options</p><h3 id="optionGroupFormTitle">Create option group</h3></div><button type="button" class="options-dialog-close" data-close-group aria-label="Close dialog">×</button></div>
          <input type="hidden" name="id">
          <section class="options-form-section">
            <h4>Group details</h4>
            <label>Group name<input name="name" maxlength="100" required placeholder="e.g. Syringe size"></label>
            <label>Description or customer instructions<textarea name="description" rows="2" maxlength="500" placeholder="These options are for syringe sizes."></textarea></label>
            <div class="options-form-controls">
              <label class="chip-toggle"><input name="is_required" type="checkbox"> Required</label>
              <label class="chip-toggle"><input name="is_enabled" type="checkbox" checked> Enabled</label>
              <label class="options-order-field">Display order<input name="sort_order" type="number" step="1" value="0"></label>
            </div>
          </section>
          <section class="options-form-section">
            <div class="options-admin-subheading"><div><h4>Choices</h4><p>Set the names and display order customers will see.</p></div><button type="button" class="secondary-button options-add-choice" data-add-choice>＋ Add choice</button></div>
            <div class="options-choice-editor"></div>
          </section>
          <section class="options-form-section">
            <div class="options-admin-subheading"><div><h4>Assigned products</h4><p>Choose one or more products for this group.</p></div><span class="options-selected-count" data-selected-product-count>0 selected</span></div>
            <input class="search-field options-product-search" type="search" placeholder="Search products">
            <div class="options-product-selector"></div>
          </section>
          <footer class="options-form-actions"><button type="button" class="secondary-button" data-cancel-group>Cancel</button><button type="submit" class="primary-button">Save changes</button></footer>
        </form>
      </dialog>
    </section>
    <section data-options-panel="addons" hidden>
      <div class="options-record-toolbar">
        <label class="options-record-search">Search add-ons<input type="search" data-addon-search placeholder="Search by name or product"></label>
        <button type="button" class="primary-button" data-new-addon>＋ New add-on</button>
      </div>
      <div class="options-admin-list" data-addon-list><p class="empty">Loading add-ons…</p></div>
      <dialog id="productAddonDialog" class="options-admin-dialog">
        <form id="productAddonForm" class="admin-form options-admin-form">
          <div class="options-form-heading"><div><p class="eyebrow">Add-ons</p><h3 id="productAddonFormTitle">Create add-on</h3></div><button type="button" class="options-dialog-close" data-close-addon aria-label="Close dialog">×</button></div>
          <input type="hidden" name="id">
          <section class="options-form-section">
            <h4>Add-on details</h4>
            <label>Add-on name<input name="name" maxlength="100" required placeholder="e.g. Gift wrapping"></label>
            <div class="options-form-controls">
              <label>Price (PHP)<input name="price" type="number" min="0" step="0.01" value="0" required></label>
              <label class="options-order-field">Display order<input name="sort_order" type="number" step="1" value="0"></label>
              <label class="chip-toggle"><input name="is_enabled" type="checkbox" checked> Enabled</label>
            </div>
          </section>
          <section class="options-form-section">
            <div class="options-admin-subheading"><div><h4>Assigned products</h4><p>Choose one or more products for this add-on.</p></div><span class="options-selected-count" data-selected-product-count>0 selected</span></div>
            <input class="search-field options-product-search" type="search" placeholder="Search products">
            <div class="options-product-selector"></div>
          </section>
          <footer class="options-form-actions"><button type="button" class="secondary-button" data-cancel-addon>Cancel</button><button type="submit" class="primary-button">Save changes</button></footer>
        </form>
      </dialog>
    </section>`;

  const groupForm = root.querySelector("#optionGroupForm");
  const addonForm = root.querySelector("#productAddonForm");
  const groupDialog = root.querySelector("#optionGroupDialog");
  const addonDialog = root.querySelector("#productAddonDialog");
  const status = root.querySelector(".options-admin-status");
  const groupList = root.querySelector("[data-option-group-list]");
  const addonList = root.querySelector("[data-addon-list]");

  function selectedProductsFor(form) {
    return form === groupForm ? selectedGroupProducts : selectedAddonProducts;
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function setFormSaving(form, isSaving) {
    form.setAttribute("aria-busy", String(isSaving));
    form.querySelectorAll("button").forEach((button) => {
      button.disabled = isSaving;
    });
  }

  function setTab(tab) {
    activeTab = tab;
    root.querySelectorAll("[data-options-tab]").forEach((button) => {
      const selected = button.dataset.optionsTab === tab;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    root.querySelectorAll("[data-options-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.optionsPanel !== tab;
    });
  }

  function selectorMarkup(form, query = "") {
    const selector = form.querySelector(".options-product-selector");
    const normalizedQuery = query.trim().toLowerCase();
    const matched = products.filter((product) =>
      String(product.name || "").toLowerCase().includes(normalizedQuery));
    selector.innerHTML = matched.length
      ? matched.map((product) => `
        <label class="options-product-option">
          <input type="checkbox" value="${esc(product.id)}" ${selectedProductsFor(form).has(String(product.id)) ? "checked" : ""}>
          <span>${esc(product.name)}</span>
        </label>`).join("")
      : '<p class="tiny-note">No products match this search.</p>';
    form.querySelector("[data-selected-product-count]").textContent =
      `${selectedProductsFor(form).size} selected`;
  }

  function bindProductSelector(form) {
    form.querySelector(".options-product-search").addEventListener("input", (event) => {
      selectorMarkup(form, event.currentTarget.value);
    });
    form.querySelector(".options-product-selector").addEventListener("change", (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      const selectedProducts = selectedProductsFor(form);
      if (input.checked) selectedProducts.add(input.value);
      else selectedProducts.delete(input.value);
      form.querySelector("[data-selected-product-count]").textContent =
        `${selectedProducts.size} selected`;
    });
  }

  function setSelectedProducts(ids, form) {
    const selectedProducts = selectedProductsFor(form);
    selectedProducts.clear();
    (ids || []).forEach((id) => selectedProducts.add(String(id)));
    form.querySelector(".options-product-search").value = "";
    selectorMarkup(form);
  }

  function choiceMarkup(choice = {}) {
    const row = document.createElement("div");
    row.className = "options-choice-row";
    row.dataset.choiceId = choice.id || "";
    row.innerHTML = `
      <label>Choice<input data-choice-name maxlength="100" value="${esc(choice.name || "")}" required placeholder="e.g. 13mm"></label>
      <label>Order<input data-choice-order type="number" step="1" value="${Number(choice.sort_order || 0)}"></label>
      <button type="button" class="secondary-button danger" data-remove-choice aria-label="Remove choice">×</button>`;
    row.querySelector("[data-remove-choice]").addEventListener("click", () => row.remove());
    return row;
  }

  function resetGroupForm() {
    groupForm.reset();
    groupForm.elements.id.value = "";
    groupForm.elements.is_enabled.checked = true;
    groupForm.elements.is_required.checked = false;
    groupForm.elements.sort_order.value = "0";
    groupForm.querySelector(".options-choice-editor").replaceChildren(choiceMarkup());
    setSelectedProducts([], groupForm);
    root.querySelector("#optionGroupFormTitle").textContent = "Create option group";
    groupForm.querySelector('[type="submit"]').textContent = "Save changes";
  }

  function resetAddonForm() {
    addonForm.reset();
    addonForm.elements.id.value = "";
    addonForm.elements.is_enabled.checked = true;
    addonForm.elements.price.value = "0";
    addonForm.elements.sort_order.value = "0";
    setSelectedProducts([], addonForm);
    root.querySelector("#productAddonFormTitle").textContent = "Create add-on";
    addonForm.querySelector('[type="submit"]').textContent = "Save changes";
  }

  function renderGroups() {
    const query = root.querySelector("[data-group-search]").value.trim().toLowerCase();
    const filteredGroups = optionGroups.filter((group) => {
      const choices = optionChoices.filter((choice) => String(choice.group_id) === String(group.id));
      const assigned = products.filter((product) =>
        groupAssignmentsFor(group.id).includes(String(product.id)));
      return [group.name, group.description, ...choices.map((choice) => choice.name), ...assigned.map((product) => product.name)]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
    if (!optionGroups.length || !filteredGroups.length) {
      groupList.innerHTML = `<p class="empty">${optionGroups.length ? "No option groups match your search." : "No option groups yet. Create your first group to get started."}</p>`;
      return;
    }
    groupList.innerHTML = filteredGroups.map((group) => {
      const choices = optionChoices.filter((choice) => String(choice.group_id) === String(group.id));
      const assigned = products.filter((product) =>
        groupAssignmentsFor(group.id).includes(String(product.id)));
      return `<article class="options-admin-card">
        <div class="options-admin-card-main">
          <div class="options-admin-card-heading"><strong>${esc(group.name)}</strong><span class="${group.is_required ? "product-option-required" : "product-option-optional"}">${group.is_required ? "Required" : "Optional"}</span><span class="${group.is_enabled ? "options-enabled" : "options-disabled"}">${group.is_enabled ? "Enabled" : "Disabled"}</span></div>
          ${group.description ? `<p>${esc(group.description)}</p>` : ""}
          <small class="options-admin-meta"><strong>Choices:</strong> ${choices.map((choice) => esc(choice.name)).join(" · ") || "None"} <span>· Order ${Number(group.sort_order || 0)}</span></small>
          <small class="options-admin-meta"><strong>Products (${assigned.length}):</strong> ${assigned.map((product) => esc(product.name)).join(", ") || "None"}</small>
        </div>
        <div class="options-admin-actions">
          <button type="button" class="secondary-button" data-edit-group="${esc(group.id)}">Edit</button>
          <button type="button" class="secondary-button" data-toggle-group="${esc(group.id)}">${group.is_enabled ? "Disable" : "Enable"}</button>
          <button type="button" class="secondary-button danger" data-delete-group="${esc(group.id)}">Delete</button>
        </div>
      </article>`;
    }).join("");
  }

  function renderAddons() {
    const query = root.querySelector("[data-addon-search]").value.trim().toLowerCase();
    const filteredAddons = addons.filter((addon) => {
      const assigned = products.filter((product) =>
        addonAssignmentsFor(addon.id).includes(String(product.id)));
      return [addon.name, ...assigned.map((product) => product.name)]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
    if (!addons.length || !filteredAddons.length) {
      addonList.innerHTML = `<p class="empty">${addons.length ? "No add-ons match your search." : "No add-ons yet. Create your first add-on to get started."}</p>`;
      return;
    }
    addonList.innerHTML = filteredAddons.map((addon) => {
      const assigned = products.filter((product) =>
        addonAssignmentsFor(addon.id).includes(String(product.id)));
      return `<article class="options-admin-card">
        <div class="options-admin-card-main">
          <div class="options-admin-card-heading"><strong>${esc(addon.name)}</strong><b class="options-addon-price">${Number(addon.price || 0) > 0 ? money(addon.price) : "Free"}</b><span class="${addon.is_enabled ? "options-enabled" : "options-disabled"}">${addon.is_enabled ? "Enabled" : "Disabled"}</span></div>
          <small class="options-admin-meta"><strong>Products (${assigned.length}):</strong> ${assigned.map((product) => esc(product.name)).join(", ") || "None"} <span>· Order ${Number(addon.sort_order || 0)}</span></small>
        </div>
        <div class="options-admin-actions">
          <button type="button" class="secondary-button" data-edit-addon="${esc(addon.id)}">Edit</button>
          <button type="button" class="secondary-button" data-toggle-addon="${esc(addon.id)}">${addon.is_enabled ? "Disable" : "Enable"}</button>
          <button type="button" class="secondary-button danger" data-delete-addon="${esc(addon.id)}">Delete</button>
        </div>
      </article>`;
    }).join("");
  }

  let groupAssignments = [];
  let addonAssignments = [];
  function groupAssignmentsFor(id) {
    return groupAssignments.filter((assignment) => String(assignment.group_id) === String(id))
      .map((assignment) => String(assignment.product_id));
  }
  function addonAssignmentsFor(id) {
    return addonAssignments.filter((assignment) => String(assignment.addon_id) === String(id))
      .map((assignment) => String(assignment.product_id));
  }

  async function load() {
    setStatus("Loading product options and add-ons…");
    const { data: isAdmin, error: accessError } = await supabaseClient.rpc("is_admin");
    if (accessError || isAdmin !== true) {
      setStatus(accessError?.message || "Administrator access is required.", true);
      groupList.innerHTML = addonList.innerHTML = "";
      return;
    }
    const results = await Promise.all([
      supabaseClient.from("products").select("id,name,is_visible").order("name"),
      supabaseClient.from("product_option_groups").select("*").order("sort_order").order("name"),
      supabaseClient.from("product_option_choices").select("*").order("sort_order").order("name"),
      supabaseClient.from("product_option_group_products").select("group_id,product_id"),
      supabaseClient.from("product_addons").select("*").order("sort_order").order("name"),
      supabaseClient.from("product_addon_products").select("addon_id,product_id")
    ]);
    const failed = results.find((result) => result.error);
    if (failed) {
      setStatus(`Could not load options and add-ons: ${failed.error.message}`, true);
      return;
    }
    products = (results[0].data || []).filter((product) => product.is_visible !== false);
    selectorMarkup(groupForm);
    selectorMarkup(addonForm);
    optionGroups = results[1].data || [];
    optionChoices = results[2].data || [];
    groupAssignments = results[3].data || [];
    addons = results[4].data || [];
    addonAssignments = results[5].data || [];
    renderGroups();
    renderAddons();
    setStatus("");
  }

  function beginEditGroup(id) {
    const group = optionGroups.find((item) => String(item.id) === String(id));
    if (!group) return;
    groupForm.elements.id.value = group.id;
    groupForm.elements.name.value = group.name;
    groupForm.elements.description.value = group.description || "";
    groupForm.elements.is_required.checked = Boolean(group.is_required);
    groupForm.elements.is_enabled.checked = Boolean(group.is_enabled);
    groupForm.elements.sort_order.value = String(group.sort_order || 0);
    const choices = optionChoices.filter((choice) => String(choice.group_id) === String(id));
    const choiceEditor = groupForm.querySelector(".options-choice-editor");
    choiceEditor.replaceChildren(...(choices.length ? choices : [{}]).map(choiceMarkup));
    setSelectedProducts(groupAssignmentsFor(id), groupForm);
    root.querySelector("#optionGroupFormTitle").textContent = "Edit option group";
    groupDialog.showModal();
  }

  function beginEditAddon(id) {
    const addon = addons.find((item) => String(item.id) === String(id));
    if (!addon) return;
    addonForm.elements.id.value = addon.id;
    addonForm.elements.name.value = addon.name;
    addonForm.elements.price.value = String(addon.price);
    addonForm.elements.is_enabled.checked = Boolean(addon.is_enabled);
    addonForm.elements.sort_order.value = String(addon.sort_order || 0);
    setSelectedProducts(addonAssignmentsFor(id), addonForm);
    root.querySelector("#productAddonFormTitle").textContent = "Edit add-on";
    addonDialog.showModal();
  }

  groupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingGroup) return;
    savingGroup = true;
    setFormSaving(groupForm, true);
    setStatus("Saving option group…");
    try {
      const choices = [...groupForm.querySelectorAll(".options-choice-row")].map((row, index) => {
        const id = row.dataset.choiceId.trim();
        return {
          ...(id ? { id } : {}),
          name: row.querySelector("[data-choice-name]").value.trim(),
          sort_order: Number(row.querySelector("[data-choice-order]").value || index)
        };
      });
      if (!choices.length || choices.some((choice) => !choice.name)) throw new Error("Add at least one named choice.");
      const duplicateNames = choices.map((choice) => choice.name.toLowerCase());
      if (new Set(duplicateNames).size !== duplicateNames.length) throw new Error("Choice names must be unique within a group.");
      if (!selectedGroupProducts.size) throw new Error("Assign the option group to at least one product.");
      const groupId = groupForm.elements.id.value || createRecordId();
      groupForm.elements.id.value = groupId;
      const payload = {
        id: groupId,
        name: groupForm.elements.name.value.trim(),
        description: groupForm.elements.description.value.trim() || null,
        is_required: groupForm.elements.is_required.checked,
        is_enabled: groupForm.elements.is_enabled.checked,
        sort_order: Number(groupForm.elements.sort_order.value || 0)
      };
      const { error } = await supabaseClient.rpc("save_product_option_group", {
        p_group: payload,
        p_choices: choices,
        p_product_ids: [...selectedGroupProducts]
      });
      if (error) throw error;
      resetGroupForm();
      groupDialog.close();
      await load();
      setStatus("Option group saved.");
    } catch (error) {
      setStatus(`Could not save option group: ${error.message}`, true);
    } finally {
      savingGroup = false;
      setFormSaving(groupForm, false);
    }
  });

  addonForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingAddon) return;
    savingAddon = true;
    setFormSaving(addonForm, true);
    setStatus("Saving add-on…");
    try {
      const price = Number(addonForm.elements.price.value);
      if (!Number.isFinite(price) || price < 0) throw new Error("Enter a valid non-negative price.");
      if (!selectedAddonProducts.size) throw new Error("Assign the add-on to at least one product.");
      const addonId = addonForm.elements.id.value || createRecordId();
      addonForm.elements.id.value = addonId;
      const payload = {
        id: addonId,
        name: addonForm.elements.name.value.trim(),
        price,
        is_enabled: addonForm.elements.is_enabled.checked,
        sort_order: Number(addonForm.elements.sort_order.value || 0)
      };
      const { error } = await supabaseClient.rpc("save_product_addon", {
        p_addon: payload,
        p_product_ids: [...selectedAddonProducts]
      });
      if (error) throw error;
      resetAddonForm();
      addonDialog.close();
      await load();
      setStatus("Add-on saved.");
    } catch (error) {
      setStatus(`Could not save add-on: ${error.message}`, true);
    } finally {
      savingAddon = false;
      setFormSaving(addonForm, false);
    }
  });

  root.querySelector("[data-new-group]").addEventListener("click", () => {
    resetGroupForm();
    groupDialog.showModal();
    groupForm.elements.name.focus();
  });
  root.querySelector("[data-new-addon]").addEventListener("click", () => {
    resetAddonForm();
    addonDialog.showModal();
    addonForm.elements.name.focus();
  });
  root.querySelector("[data-close-group]").addEventListener("click", () => groupDialog.close());
  root.querySelector("[data-close-addon]").addEventListener("click", () => addonDialog.close());
  groupForm.querySelector("[data-cancel-group]").addEventListener("click", () => groupDialog.close());
  addonForm.querySelector("[data-cancel-addon]").addEventListener("click", () => addonDialog.close());
  groupDialog.addEventListener("close", resetGroupForm);
  addonDialog.addEventListener("close", resetAddonForm);
  groupDialog.addEventListener("cancel", (event) => {
    if (savingGroup) event.preventDefault();
  });
  addonDialog.addEventListener("cancel", (event) => {
    if (savingAddon) event.preventDefault();
  });
  root.querySelector("[data-group-search]").addEventListener("input", renderGroups);
  root.querySelector("[data-addon-search]").addEventListener("input", renderAddons);

  root.querySelectorAll("[data-options-tab]").forEach((button) =>
    button.addEventListener("click", () => setTab(button.dataset.optionsTab)));
  bindProductSelector(groupForm);
  bindProductSelector(addonForm);
  groupForm.querySelector("[data-add-choice]").addEventListener("click", () =>
    groupForm.querySelector(".options-choice-editor").append(choiceMarkup()));

  groupList.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.editGroup) return beginEditGroup(button.dataset.editGroup);
    const group = optionGroups.find((item) =>
      String(item.id) === String(button.dataset.toggleGroup || button.dataset.deleteGroup));
    if (!group) return;
    try {
      if (button.dataset.toggleGroup) {
        const { error } = await supabaseClient.from("product_option_groups")
          .update({ is_enabled: !group.is_enabled }).eq("id", group.id);
        if (error) throw error;
      } else if (button.dataset.deleteGroup && confirm(`Delete option group “${group.name}”?`)) {
        const { error } = await supabaseClient.from("product_option_groups").delete().eq("id", group.id);
        if (error) throw error;
      } else return;
      await load();
    } catch (error) {
      setStatus(`Could not update option group: ${error.message}`, true);
    }
  });

  addonList.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.editAddon) return beginEditAddon(button.dataset.editAddon);
    const addon = addons.find((item) =>
      String(item.id) === String(button.dataset.toggleAddon || button.dataset.deleteAddon));
    if (!addon) return;
    try {
      if (button.dataset.toggleAddon) {
        const { error } = await supabaseClient.from("product_addons")
          .update({ is_enabled: !addon.is_enabled }).eq("id", addon.id);
        if (error) throw error;
      } else if (button.dataset.deleteAddon && confirm(`Delete add-on “${addon.name}”?`)) {
        const { error } = await supabaseClient.from("product_addons").delete().eq("id", addon.id);
        if (error) throw error;
      } else return;
      await load();
    } catch (error) {
      setStatus(`Could not update add-on: ${error.message}`, true);
    }
  });

  groupForm.querySelector(".options-choice-editor").append(choiceMarkup());
  selectorMarkup(groupForm);
  selectorMarkup(addonForm);
  load();
})();
