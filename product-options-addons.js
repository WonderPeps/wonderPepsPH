(() => {
  "use strict";

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => new Intl.NumberFormat("en-PH", {
    style: "currency", currency: "PHP", maximumFractionDigits: 2
  }).format(Number(value || 0));
  const dialog = document.createElement("dialog");
  dialog.className = "product-options-dialog";
  dialog.setAttribute("aria-labelledby", "productOptionsTitle");
  document.body.append(dialog);

  let groups = [];
  let groupAssignments = [];
  let addons = [];
  let addonAssignments = [];

  function getForProduct(productId) {
    const assignedGroups = new Set(groupAssignments
      .filter((assignment) => String(assignment.product_id) === String(productId))
      .map((assignment) => String(assignment.group_id)));
    const assignedAddons = new Set(addonAssignments
      .filter((assignment) => String(assignment.product_id) === String(productId))
      .map((assignment) => String(assignment.addon_id)));

    return {
      groups: groups.filter((group) => assignedGroups.has(String(group.id))),
      addons: addons.filter((addon) => assignedAddons.has(String(addon.id)))
    };
  }

  async function load(productIds) {
    if (!productIds.length) {
      groups = [];
      groupAssignments = [];
      addons = [];
      addonAssignments = [];
      return;
    }

    const [groupResult, groupAssignmentResult, addonResult, addonAssignmentResult] = await Promise.all([
      supabaseClient.from("product_option_groups").select("*").eq("is_enabled", true).order("sort_order"),
      supabaseClient.from("product_option_group_products").select("group_id,product_id").in("product_id", productIds),
      supabaseClient.from("product_addons").select("*").eq("is_enabled", true).order("sort_order"),
      supabaseClient.from("product_addon_products").select("addon_id,product_id").in("product_id", productIds)
    ]);

    const failed = [groupResult, groupAssignmentResult, addonResult, addonAssignmentResult]
      .find((result) => result.error);
    if (failed) throw failed.error;

    groupAssignments = groupAssignmentResult.data || [];
    addonAssignments = addonAssignmentResult.data || [];

    const groupIds = [...new Set(groupAssignments.map((assignment) => String(assignment.group_id)))];
    const choiceResult = groupIds.length
      ? await supabaseClient.from("product_option_choices").select("*")
        .in("group_id", groupIds).eq("is_enabled", true).order("sort_order")
      : { data: [], error: null };
    if (choiceResult.error) throw choiceResult.error;

    const enabledGroupIds = new Set((groupResult.data || []).map((group) => String(group.id)));
    const choicesByGroup = new Map();
    for (const choice of choiceResult.data || []) {
      const key = String(choice.group_id);
      if (!enabledGroupIds.has(key)) continue;
      if (!choicesByGroup.has(key)) choicesByGroup.set(key, []);
      choicesByGroup.get(key).push(choice);
    }

    groups = (groupResult.data || [])
      .filter((group) => groupAssignments.some((assignment) =>
        String(assignment.group_id) === String(group.id)))
      .map((group) => ({ ...group, choices: choicesByGroup.get(String(group.id)) || [] }));
    const enabledAddonIds = new Set((addonResult.data || []).map((addon) => String(addon.id)));
    addons = (addonResult.data || []).filter((addon) =>
      addonAssignments.some((assignment) =>
        enabledAddonIds.has(String(assignment.addon_id)) &&
        String(assignment.addon_id) === String(addon.id)));
  }

  function selectedIds(selections, idKey) {
    return new Set((selections || []).map((item) => String(item[idKey] || "")));
  }

  function selectedAddonQuantities(selections) {
    return new Map((selections || []).map((item) => {
      const quantity = item.quantity == null ? 1 : Number(item.quantity);
      return [
        String(item.addon_id || ""),
        Number.isInteger(quantity) && quantity >= 0 && quantity <= 99 ? quantity : 0
      ];
    }));
  }

  function open(product, initial = null, onSave = () => {}) {
    const config = getForProduct(product.id);

    const initialOptions = selectedIds(initial?.optionSelections, "choice_id");
    const initialAddons = selectedAddonQuantities(initial?.addonSelections);
    const stock = Math.max(0, Number(initial?.stock ?? product.stock ?? 1));
    const quantity = Math.min(stock || 1, Math.max(1, Number(initial?.quantity || 1)));

    dialog.innerHTML = `
      <div class="product-options-card">
        <header class="product-options-header">
          <div><p class="eyebrow">Customize your item</p><h2 id="productOptionsTitle">Choose Options</h2></div>
          <button type="button" class="icon-button" data-options-close aria-label="Close options">×</button>
        </header>
        <p class="product-options-product">${escapeHtml(product.name)}</p>
        ${initial?.variantName ? `<p class="tiny-note">Variant: ${escapeHtml(initial.variantName)}</p>` : ""}
        <div class="product-options-content">
          ${!config.groups.length && !config.addons.length ? '<p class="tiny-note">Previously selected options are no longer available. Save to clear them from this cart item.</p>' : ""}
          ${config.groups.map((group) => `
            <section class="product-option-group">
              <div class="product-option-heading">
                <h3>${escapeHtml(group.name)} ${group.is_required ? '<span class="product-option-required">Required</span>' : '<span class="product-option-optional">Optional</span>'}</h3>
                ${group.description ? `<p>${escapeHtml(group.description)}</p>` : ""}
              </div>
              <div class="product-option-pills" role="radiogroup" aria-label="${escapeHtml(group.name)}">
                ${group.choices.map((choice) => `
                  <label class="product-option-pill">
                    <input type="radio" name="option-${escapeHtml(group.id)}" value="${escapeHtml(choice.id)}"
                      data-optional-choice="${group.is_required ? "false" : "true"}"
                      data-selected="${initialOptions.has(String(choice.id)) ? "true" : "false"}"
                      ${initialOptions.has(String(choice.id)) ? "checked" : ""}>
                    <span>${escapeHtml(choice.name)}</span>
                  </label>
                `).join("")}
              </div>
            </section>
          `).join("")}
          ${config.addons.length ? `
            <section class="product-option-group">
              <div class="product-option-heading"><h3>Add-ons <span class="product-option-optional">Optional</span></h3><p>Choose add-on quantities for each product unit.</p></div>
              <div class="product-addon-list">
                ${config.addons.map((addon) => `
                  <div class="product-addon-choice" data-addon-id="${escapeHtml(addon.id)}">
                    <div class="product-addon-copy">
                      <strong>${escapeHtml(addon.name)}</strong>
                      <small>${Number(addon.price || 0) > 0 ? `${money(addon.price)} each` : "Free"}</small>
                    </div>
                    <div class="product-addon-quantity" role="group" aria-label="${escapeHtml(addon.name)} quantity">
                      <button type="button" data-addon-decrease aria-label="Decrease ${escapeHtml(addon.name)} quantity" ${Number(initialAddons.get(String(addon.id)) || 0) < 1 ? "disabled" : ""}>−</button>
                      <span data-addon-quantity>${Number(initialAddons.get(String(addon.id)) || 0)}</span>
                      <button type="button" data-addon-increase aria-label="Increase ${escapeHtml(addon.name)} quantity" ${Number(initialAddons.get(String(addon.id)) || 0) >= 99 ? "disabled" : ""}>+</button>
                    </div>
                  </div>
                `).join("")}
              </div>
              <div class="product-addon-summary" data-addon-summary aria-live="polite"></div>
            </section>
          ` : ""}
          ${config.addons.length ? `<label class="product-options-quantity">Quantity
            <input name="options-quantity" type="number" min="1" max="${stock || 1}" value="${quantity}" required>
          </label>` : ""}
          <p class="product-options-error" role="alert" hidden></p>
        </div>
        <button type="button" class="primary-button full" data-options-save>Save Options</button>
      </div>`;

    const error = dialog.querySelector(".product-options-error");
    const quantityInput = dialog.querySelector('[name="options-quantity"]');
    dialog.querySelectorAll('input[type="radio"][data-optional-choice="true"]').forEach((input) => {
      input.addEventListener("click", () => {
        if (input.checked && input.dataset.selected === "true") {
          input.checked = false;
          input.dataset.selected = "false";
        }
      });
      input.addEventListener("change", () => {
        [...dialog.querySelectorAll('input[type="radio"]')]
          .filter((choice) => choice.name === input.name)
          .forEach((choice) => {
          choice.dataset.selected = String(choice.checked);
        });
      });
    });
    const addonSubtotal = () => [...dialog.querySelectorAll(".product-addon-choice")]
      .reduce((total, row) => {
        const addon = config.addons.find((item) => String(item.id) === row.dataset.addonId);
        const quantity = Number(row.querySelector("[data-addon-quantity]").textContent);
        return total + Math.max(0, Number(addon?.price || 0)) * quantity;
      }, 0);
    const updateAddonSummary = () => {
      const summary = dialog.querySelector("[data-addon-summary]");
      if (!summary) return;
      const perProduct = addonSubtotal();
      const productQuantity = Number(quantityInput.value || 1);
      summary.innerHTML = `<span>Add-ons subtotal per product</span><strong>${money(perProduct)}</strong>${
        productQuantity > 1
          ? `<small>Applied to ${productQuantity} product units: ${money(perProduct * productQuantity)}</small>`
          : ""
      }`;
    };
    dialog.querySelectorAll(".product-addon-choice").forEach((row) => {
      const quantityLabel = row.querySelector("[data-addon-quantity]");
      const update = (delta) => {
        const nextQuantity = Math.max(0, Math.min(99, Number(quantityLabel.textContent) + delta));
        quantityLabel.textContent = String(nextQuantity);
        row.querySelector("[data-addon-decrease]").disabled = nextQuantity === 0;
        row.querySelector("[data-addon-increase]").disabled = nextQuantity === 99;
        updateAddonSummary();
      };
      row.querySelector("[data-addon-decrease]").addEventListener("click", () => update(-1));
      row.querySelector("[data-addon-increase]").addEventListener("click", () => update(1));
    });
    quantityInput?.addEventListener("input", updateAddonSummary);
    updateAddonSummary();
    dialog.querySelector("[data-options-close]").addEventListener("click", () => dialog.close());
    dialog.querySelector("[data-options-save]").addEventListener("click", () => {
      const optionSelections = [];
      for (const group of config.groups) {
        const selected = [...dialog.querySelectorAll('input[type="radio"]:checked')]
          .find((input) => input.name === `option-${group.id}`);
        if (group.is_required && !selected) {
          error.textContent = `Please choose an option for ${group.name}.`;
          error.hidden = false;
          return;
        }
        if (!selected) continue;
        const choice = group.choices.find((candidate) => String(candidate.id) === selected.value);
        if (choice) optionSelections.push({
          group_id: group.id,
          group_name: group.name,
          choice_id: choice.id,
          choice_name: choice.name
        });
      }

      const addonSelections = [...dialog.querySelectorAll(".product-addon-choice")]
        .map((row) => {
          const addon = config.addons.find((candidate) => String(candidate.id) === row.dataset.addonId);
          const quantity = Number(row.querySelector("[data-addon-quantity]").textContent);
          if (!addon || quantity === 0) return null;
          return {
            addon_id: addon.id,
            name: addon.name,
            unit_price: Number(addon.price || 0),
            quantity
          };
        })
        .filter(Boolean);
      const chosenQuantity = quantityInput ? Number(quantityInput.value) : quantity;
      if (!Number.isInteger(chosenQuantity) || chosenQuantity < 1 || chosenQuantity > stock) {
        error.textContent = "Please enter a valid quantity within the available stock.";
        error.hidden = false;
        return;
      }

      dialog.close();
      onSave({ optionSelections, addonSelections, quantity: chosenQuantity });
    });
    dialog.showModal();
  }

  function refreshCartItem(item) {
    const config = getForProduct(item.productId);
    let valid = true;
    item.optionSelections = (item.optionSelections || []).map((selection) => {
      const group = config.groups.find((candidate) => String(candidate.id) === String(selection.group_id));
      const choice = group?.choices.find((candidate) => String(candidate.id) === String(selection.choice_id));
      if (!group || !choice) {
        valid = false;
        return selection;
      }
      return { ...selection, group_name: group.name, choice_name: choice.name };
    });
    item.addonSelections = (item.addonSelections || []).map((selection) => {
      const addon = config.addons.find((candidate) => String(candidate.id) === String(selection.addon_id));
      if (!addon) {
        valid = false;
        return selection;
      }
      const quantity = selection.quantity == null ? 1 : Number(selection.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) valid = false;
      return { ...selection, name: addon.name, unit_price: Number(addon.price || 0), quantity };
    });
    return valid;
  }

  window.ProductOptions = { load, getForProduct, refreshCartItem, hasOptions: (id) => {
    const config = getForProduct(id);
    return Boolean(config.groups.length || config.addons.length);
  }, open };
})();
