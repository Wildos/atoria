import * as utils from "../../utils/module.mjs";
import * as helpers from "../../utils/helpers.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

export default class AtoriaActorSheetV2 extends HandlebarsApplicationMixin(
  ActorSheetV2,
) {
  constructor(options = {}) {
    super(options);
    this.isEditingMode = false;
  }

  static PARTS = {};

  expanded_section = [];

  static DEFAULT_OPTIONS = {
    classes: ["atoria", "actor"],
    position: {
      left: 250,
    },
    window: {
      resizable: true,
    },
    form: {
      submitOnChange: true,
    },
    actions: {
      toggleEditingMode: this._toggleEditingMode,
      onEditImage: this._onEditImage,
      createItem: this._createItem,
      editItem: this._editItem,
      deleteItem: this._deleteItem,
      rollable: this._rollSkill,
      expandSection: {
        handler: this._expandSection,
        buttons: [0, 2],
      },
      rollableExpand: {
        handler: this._rollableExpand,
        buttons: [0, 2],
      },
      toggleSkillVisibility: this._toggleSkillVisibility,
      toggleAttribute: this._toggleAttribute,
      toggleEffect: this._toggleEffect,
      combatRoll: this._combatRoll,
      applyTimePhase: {
        handler: this._applyTimePhase,
        buttons: [0],
      },
      editHealingInactive: this._editHealingInactive,
      editIncurable: this._editIncurable,
    },
  };

  get title() {
    const is_token = this.document?.isToken ?? false;
    const token_string = is_token ? "[Token] " : "";
    return `${token_string}${game.i18n.localize(this.document.name)}`;
  }

  /** @override */
  _getHeaderControls() {
    const controls = this.options.window.controls;

    // Portrait image
    const img = this.actor.img;
    controls.find((c) => c.action === "showPortraitArtwork").visible =
      img !== CONST.DEFAULT_TOKEN;

    // Token image
    const pt = this.actor.prototypeToken;
    const tex = pt.texture.src;
    const show_token_art = !(
      pt.randomImg || [null, undefined, CONST.DEFAULT_TOKEN].includes(tex)
    );
    controls.find((c) => c.action === "showTokenArtwork").visible =
      show_token_art;

    return controls;
  }

  async close(options = {}) {
    return super.close(options);
  }

  async _prepareContext(options) {
    const context = {
      isEditingMode: this.isEditingMode,

      editable: this.isEditable,
      owner: this.document.isOwner,
      limited: this.document.limited,
      gm: game.user.isGM,

      token: this.document.token,

      actor: this.actor,
      system: this.actor.system,
      systemSource: this.actor.system._source,
      flags: this.actor.flags,

      fields: this.document.schema.fields,
      systemFields: this.document.system.schema.fields,

      ruleset: utils.ruleset,

      inputs: foundry.applications.fields,
    };

    if (this.classList) {
      if (this.isEditingMode) this.classList.add("editing-mode");
      else this.classList.remove("editing-mode");
    }

    return context;
  }

  async _preparePartContext(partId, context, options) {
    await super._preparePartContext(partId, context, options);
    switch (partId) {
      case "body":
        context.items = await Promise.all(
          this.actor.items.map(async (i) => {
            i.systemFields = i.system.schema.fields;
            i.keywords_recap = i.getKeywordRecap();

            return i;
          }),
        );
        context.items.sort((a, b) => (a.sort || 0) - (b.sort || 0));

        context.effects = await Promise.all(
          this.actor.effects.map(async (i) => {
            i.descriptive_tooltip =
              await foundry.applications.handlebars.renderTemplate(
                CONFIG.ATORIA.EFFECT_TOOLTIP_TEMPLATES,
                {
                  effect: i,
                },
              );
            return i;
          }),
        );
        context.effects.sort((a, b) => (a.sort || 0) - (b.sort || 0));
        break;
    }
    return context;
  }

  static async _toggleEditingMode(_event, _target) {
    this.isEditingMode = !this.isEditingMode;
    this.render();
  }

  static async _onEditImage(_event, target) {
    const attr = target.dataset.edit;
    const current = foundry.utils.getProperty(this.document, attr);
    const { img } =
      this.document.constructor.getDefaultArtwork?.(this.document.toObject()) ??
      {};
    const fp = new FilePicker({
      current,
      type: "image",
      redirectToRoot: img ? [img] : [],
      callback: (path) => {
        target.src = path;
        return this.document.update({ [attr]: path });
      },
      top: this.position.top + 40,
      left: this.position.left + 10,
    });
    return fp.browse();
  }

  static async _createItem(_event, target) {
    const item_data = {};
    for (const [key, value] of Object.entries(target.dataset)) {
      // Ignore sheet-action related keys
      if (["action", "open"].includes(key)) continue;
      foundry.utils.setProperty(item_data, key, value);
    }
    const item = await this.document?.createSubItem(item_data);
    if (target.dataset.open && item !== undefined) item.sheet.render(true);
  }

  static async _editItem(event, target) {
    const { itemId, effectId } = target.dataset;
    if (itemId !== undefined) await this.document?.editSubItem(itemId);
    if (effectId !== undefined) await this.document?.editEffect(effectId);
  }

  static async _deleteItem(_event, target) {
    const { itemId, effectId } = target.dataset;
    if (itemId !== undefined) await this.document?.deleteSubItem(itemId);
    if (effectId !== undefined) await this.document?.deleteEffect(effectId);
  }

  static async _rollSkill(_event, skill_title) {
    const { skillPath, itemId } = skill_title.dataset;
    if (skillPath !== undefined) await this.actor.rollSkill(skillPath);
    else if (itemId !== undefined)
      await this.actor.items.get(itemId).rollAction();
  }

  static async _expandSection(event, _expand_control) {
    // if (event.button != 2) return;
    const ref_expand_control = event.target.closest("[data-expand-id]");
    const $expand_control = $(ref_expand_control);
    const { expandId } = ref_expand_control.dataset;

    if (!expandId) {
      console.warn("Undefined data-expand-id");
      return;
    }
    if (this.expanded_section.includes(expandId))
      this.expanded_section.splice(this.expanded_section.indexOf(expandId), 1);
    else this.expanded_section.push(expandId);
    $expand_control.toggleClass("expanded");
  }

  static async _rollableExpand(event, target) {
    switch (event.button) {
      case 0:
        const { skillPath, itemId } = target.dataset;
        if (skillPath !== undefined) await this.actor.rollSkill(skillPath);
        else if (itemId !== undefined)
          await this.actor.items.get(itemId).rollAction();
        break;
      case 2:
        const { expandId } = target.dataset;

        if (!expandId) {
          console.warn("Undefined data-expand-id");
          return;
        }
        const $expand_control = $(target);
        if (this.expanded_section.includes(expandId))
          this.expanded_section.splice(
            this.expanded_section.indexOf(expandId),
            1,
          );
        else this.expanded_section.push(expandId);
        $expand_control.toggleClass("expanded");
        break;
    }
  }

  static async _toggleSkillVisibility(_event, target) {
    if (!this.isEditable) return;
    const { skillPath } = target.dataset;
    if (!skillPath) return;

    const hidden_skills =
      this.document.getFlag("atoria", "hidden_skills") ?? [];
    if (hidden_skills.includes(skillPath))
      hidden_skills.splice(hidden_skills.indexOf(skillPath), 1);
    else hidden_skills.push(skillPath);
    this.document.setFlag("atoria", "hidden_skills", hidden_skills);
  }

  static async _toggleAttribute(_event, target) {
    const { name } = target.dataset;
    await this.actor.update({
      [`${name}`]: !foundry.utils.getProperty(this.actor, name),
    });
  }

  static async _toggleEffect(_event, target) {
    const { effectId } = target.dataset;
    const effect = this.actor.effects.get(effectId);
    if (!effect) {
      console.warn("Undefined effect-id");
      return;
    }
    await effect.update({
      disabled: !effect.disabled,
    });
  }

  static async _combatRoll(_event, target) {
    const { type } = target.dataset;
    this.actor.rollCombatSkill(type);
  }

  static async _applyTimePhase(_event, target) {
    const { timePhase } = target.dataset;
    if (!timePhase) return;
    await this.actor.applyTimePhase(timePhase);
  }

  static async _editHealingInactive(_event, target) {
    const { amount } = target.dataset;
    let new_amount = amount;
    if (new_amount == this.actor.system.healing_inactive.amount)
      new_amount -= 1;
    await this.actor.update({
      "system.healing_inactive.amount": new_amount,
    });
  }
  static async _editIncurable(_event, target) {
    const { amount } = target.dataset;
    let new_amount = amount;
    if (new_amount == this.actor.system.healing_inactive.incurable)
      new_amount -= 1;
    await this.actor.update({
      "system.healing_inactive.incurable": new_amount,
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const html = $(this.element);

    // Ensure height is adjusted on edit.
    html.find("textarea.textarea-auto-resize").on("input", function () {
      this.nextElementSibling.textContent = this.value;
    });

    html.find(`.atoria-expand-control`).each((_idx, element) => {
      const $element = $(element);
      const { expandId, expandDefault } = element.dataset;

      let is_toggled = this.expanded_section.includes(expandId);
      let is_expand_default = expandDefault === "true";

      if (is_toggled != is_expand_default) {
        $element.addClass("expanded");
      }
    });

    if (!this.isEditable) return;

    new foundry.applications.ux.DragDrop.implementation({
      dragSelector:
        "[data-drag][data-item-id] > input, [data-drag][data-item-id]",
      permissions: {
        dragstart: this._canDragStart.bind(this),
        drop: this._canDragDrop.bind(this),
      },
      callbacks: {
        dragstart: this._onDragStart.bind(this),
        drop: this._onDropItem.bind(this),
      },
    }).bind(this.element);
    new foundry.applications.ux.DragDrop.implementation({
      dragSelector:
        "[data-drag][data-effect-id] > input, [data-drag][data-effect-id]",
      permissions: {
        dragstart: this._canDragStart.bind(this),
        drop: this._canDragDrop.bind(this),
      },
      callbacks: {
        dragstart: this._onDragStart.bind(this),
        drop: this._onDropActiveEffect.bind(this),
      },
    }).bind(this.element);

    html.on("change", ".item-update", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      if ((event.target.dataset.name ?? "") === "") return;

      const itemId = event.target.closest("[data-item-id]")?.dataset.itemId;
      if (!itemId) return;

      event.stopImmediatePropagation();
      const item = await this.actor.items.get(itemId);
      if (!item) return;

      const value =
        event.target.type === "checkbox"
          ? event.target.checked
          : event.target.value;
      item.update({ [event.target.dataset.name]: value });
    });

    html.on("click", ".item-img-toggle-update", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      if ((event.target.dataset.name ?? "") === "") return;

      const itemId = event.target.closest("[data-item-id]")?.dataset.itemId;
      if (!itemId) return;

      event.stopImmediatePropagation();
      const item = await this.actor.items.get(itemId);
      if (!item) return;

      const value = !foundry.utils.getProperty(item, event.target.dataset.name);
      item.update({ [event.target.dataset.name]: value });
    });

    this.#disableAttributesChangedByActiveEffect();
  }

  #disableAttributesChangedByActiveEffect() {
    for (const attribute_path of Object.keys(
      foundry.utils.flattenObject(this.actor.overrides),
    )) {
      const element = this.element.querySelector(`[name="${attribute_path}"]`);
      if (element) {
        element.disabled = true;
        element.dataset.tooltip = game.i18n.format(
          "ATORIA.Sheet.Disabled_by_active_effect",
          { tooltip: game.i18n.localize(element.dataset.tooltip) },
        );
      }
    }
  }

  _canDragStart(selector) {
    return this.isEditable;
  }

  _canDragDrop(selector) {
    return this.isEditable;
  }

  _onDragStart(event) {
    const el = event.currentTarget;
    const click_el = event.target;

    if (click_el.tagName == "INPUT") {
      event.preventDefault();
      return;
    }

    if ("link" in event.target.dataset) return;

    let dragData = undefined;

    if (el.dataset.itemId !== undefined) {
      let item = this.actor.items.get(el.dataset.itemId);
      dragData = item?.toDragData();
    }

    if (el.dataset.effectId !== undefined) {
      let effect = this.actor.effects.get(el.dataset.effectId);
      dragData = effect?.toDragData();
    }

    if (!dragData) return;

    event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
  }

  async _onDropItem(event, data) {
    if (!this.actor.isOwner) return false;
    const item = await Item.implementation.fromDropData(data);

    if (this.actor.uuid === item.parent?.uuid)
      return this._onSortItem(event, item);

    return this._onDropItemCreate(item, event);
  }

  async _onDropActiveEffect(event, data) {
    const aeCls = getDocumentClass("ActiveEffect");
    const effect = await aeCls.fromDropData(data);
    if (!this.actor.isOwner || !effect) return false;

    if (this.actor.uuid === effect.parent?.uuid)
      return this._onSortEffect(event, effect);
    return aeCls.create(effect, { parent: this.actor });
  }

  async _onDropItemCreate(itemData, event) {
    itemData = itemData instanceof Array ? itemData : [itemData];
    return this.actor.createEmbeddedDocuments("Item", itemData);
  }

  _onSortItem(event, item) {
    const items = this.actor.items;
    const dropTarget = event.target.closest("[data-item-id]");
    if (!dropTarget) return;
    const target = items.get(dropTarget.dataset.itemId);

    if (item.id === target.id) return;

    const siblings = [];
    for (let el of dropTarget.parentElement.children) {
      const siblingId = el.dataset.itemId;
      if (siblingId && siblingId !== item.id)
        siblings.push(items.get(el.dataset.itemId));
    }

    const sortUpdates = foundry.utils.performIntegerSort(item, {
      target,
      siblings,
    });
    const updateData = sortUpdates.map((u) => {
      const update = u.update;
      update._id = u.target._id;
      return update;
    });

    return this.actor.updateEmbeddedDocuments("Item", updateData);
  }

  _onSortEffect(event, effect) {
    const effects = this.actor.effects;
    const dropTarget = event.target.closest("[data-effect-id]");
    if (!dropTarget) return;
    const target = effects.get(dropTarget.dataset.effectId);

    if (effect.id === target.id) return;

    const siblings = [];
    for (let el of dropTarget.parentElement.children) {
      const siblingId = el.dataset.effectId;
      if (siblingId && siblingId !== effect.id)
        siblings.push(effects.get(el.dataset.effectId));
    }

    const sortUpdates = foundry.utils.performIntegerSort(effect, {
      target,
      siblings,
    });
    const updateData = sortUpdates.map((u) => {
      const update = u.update;
      update._id = u.target._id;
      return update;
    });

    return this.actor.updateEmbeddedDocuments("ActiveEffect", updateData);
  }
}
