import * as utils from "../utils/module.mjs";
import * as rolls from "../rolls/module.mjs";
import RULESET from "../utils/ruleset.mjs";
import * as model_utils from "../models/helpers.mjs";
import { AtoriaRollDialog } from "../sheets/module.mjs";

export default class AtoriaItem extends Item {
  // Prepare data for the item execute the following, in order:
  // data reset (to clear active effects),
  // prepareBaseData(),
  // prepareEmbeddedDocuments() (including active effects),
  // prepareDerivedData().

  prepareBaseData() {
    super.prepareBaseData();
  }

  async prepareDerivedData() {
    await super.prepareDerivedData();
    this.descriptive_tooltip =
      await foundry.applications.handlebars.renderTemplate(
        CONFIG.ATORIA.ITEM_TOOLTIP_TEMPLATES[this.type],
        {
          item: this,
          systemFields: this.system.schema.fields,
          keywords_recap: this.getKeywordRecap(),
        },
      );
    if (this.system.usable_actable_modifiers !== undefined) {
      let invalid_ids = this.system.usable_actable_modifiers.flatMap((id) => {
        let usable_actable = this.actor.items.get(id);
        return usable_actable !== undefined ? [] : id;
      });
      for (const id of invalid_ids) {
        this.disableActableModifier(id);
      }
    }
    if (this.system.usable_actable_modifiers_typed !== undefined) {
      let invalid_ids = this.system.usable_actable_modifiers_typed.flatMap(
        (data) => {
          let usable_actable = this.actor.items.get(data.uuid);
          return usable_actable !== undefined
            ? []
            : data?.uuid !== undefined
              ? data.uuid
              : data;
        },
      );
      if (!invalid_ids.length == 0) {
        this.system.usable_actable_modifiers_typed =
          this.system.usable_actable_modifiers_typed.filter(
            (data) => !invalid_ids.includes(data.uuid),
          );
      }
    }
  }

  prepareEmbeddedDocuments() {
    super.prepareEmbeddedDocuments();
    if (["armor", "weapon"].includes(this.type)) {
      for (const collectionName of Object.keys(
        this.constructor.hierarchy || {},
      )) {
        for (let e of this.getEmbeddedCollection(collectionName)) {
          e.disabled = !this.system.is_worn;
        }
      }
    }
  }

  getRollData() {
    const rollData = {
      descriptive_tooltip: this.descriptive_tooltip,
      ...this.system,
    };

    if (!this.actor) return rollData;

    rollData.actor = this.actor.getRollData();

    return rollData;
  }

  toObject() {
    const data = super.toObject();
    data.owner = this.actor;
    return data;
  }

  toPlainObject() {
    const data = { ...this };

    data.system = this.system.toPlainObject();
    data.effects = this.effects?.size > 0 ? this.effects.contents : [];

    return data;
  }

  async addSubElement(sub_element_path) {
    if (sub_element_path === undefined) {
      console.warn(
        `Invalid sub-element category path given for sub-element handling: '${sub_element_path}'`,
      );
      return;
    }
    const sub_element_category = foundry.utils.getProperty(
      this.system,
      sub_element_path,
    );
    if (sub_element_category === undefined || sub_element_category === null) {
      console.warn(
        `Invalid sub-element category path given for sub-element handling: '${sub_element_path}'`,
      );
      return;
    }
    if (!Array.isArray(sub_element_category)) {
      console.warn(
        `Unexpected sub_element_category's type: '${typeof sub_element_category}'`,
      );
      return;
    }
    const sub_element_schema = this.system.schema.getField(sub_element_path);
    const new_sub_element = sub_element_schema.element.getInitialValue();
    sub_element_category.push(new_sub_element);
    await this.update({
      [`system.${sub_element_path}`]: sub_element_category,
    });
    this.render();
  }

  async deleteSubElement(sub_element_path, subElementIndex) {
    if (sub_element_path === undefined) {
      console.warn(
        `Invalid sub-element category path given for sub-element handling: '${sub_element_path}'`,
      );
      return;
    }
    const sub_element_category = foundry.utils.getProperty(
      this.system,
      sub_element_path,
    );
    if (sub_element_category === undefined || sub_element_category === null) {
      console.warn(
        `Invalid sub-element category path given for sub-element handling: '${sub_element_path}'`,
      );
      return;
    }
    if (!Array.isArray(sub_element_category)) {
      console.warn(
        `Unexpected sub_element_category's type: '${typeof sub_element_category}'`,
      );
      return;
    }
    if (
      subElementIndex === undefined ||
      subElementIndex >= sub_element_category.length
    ) {
      console.warn(
        `Invalid sub-element index given for sub-element deletion: '${subElementIndex}'`,
      );
      return;
    }

    const confirmed = await utils.confirmDeletion(
      sub_element_category[subElementIndex]?.name,
    );
    if (!confirmed) return;

    sub_element_category.splice(Number(subElementIndex), 1);
    await this.update({
      [`system.${sub_element_path}`]: sub_element_category,
    });
    this.render();
  }

  async createEffect(config) {
    if (config.name === undefined) {
      const new_name = "ATORIA.Sheet.New_name";
      config.name = game.i18n.format(new_name, {
        type: game.i18n.localize(`TYPES.Effect`),
      });
    }
    delete config.type;
    const created_effect = await ActiveEffect.create(config, {
      parent: this,
    });
    return created_effect;
  }

  async editEffect(effect_id) {
    const effect = effect_id ? this.effects.get(effect_id) : null;
    if (effect === null || effect === undefined) {
      console.warn(`Missing or invalid effect-id: '${effect_id}'`);
      return;
    }
    effect.sheet.render(true);
  }

  async deleteEffect(effect_id) {
    const effect = effect_id ? this.effects.get(effect_id) : null;
    if (effect === null || effect === undefined) {
      console.warn(`Missing or invalid effect-id: '${effect_id}'`);
      return;
    }
    const confirmed = await utils.confirmDeletion(effect.name);
    if (!confirmed) return;
    effect.delete();
  }

  getEncumbrance() {
    const inventory_item_types = ["kit", "armor", "weapon"];
    if (!inventory_item_types.includes(this.type)) return 0.0;
    if (this.type === "kit")
      return this.system.encumbrance * this.system.quantity;
    if (this.type === "armor")
      return this.system.is_worn
        ? this.system.worn_encumbrance
        : this.system.encumbrance;
    return this.system.encumbrance;
  }

  enableActableModifier(action_modifier_id, actable_type = undefined) {
    if (action_modifier_id === undefined) {
      console.warn(
        `Invalid action_modifier_id given for handling: '${action_modifier_id}'`,
      );
      return;
    }
    if (actable_type === undefined) {
      const new_usable_actable_modifiers = foundry.utils.deepClone(
        this.system.usable_actable_modifiers,
      );
      if (this.system.usable_actable_modifiers.includes(action_modifier_id)) {
        console.warn(
          `Addition error: action_modifier_id '${action_modifier_id}' already present in list of item ${this._id}`,
        );
        return;
      }
      new_usable_actable_modifiers.push(action_modifier_id);
      this.update({
        "system.usable_actable_modifiers": new_usable_actable_modifiers,
      });
    } else {
      const new_usable_actable_modifiers_typed = foundry.utils.deepClone(
        this.system.usable_actable_modifiers_typed,
      );
      let found_entry = new_usable_actable_modifiers_typed.find(
        (element) => element.uuid == action_modifier_id,
      );
      if (found_entry === undefined) {
        found_entry = {
          uuid: action_modifier_id,
          contact: false,
          apart: false,
        };
        new_usable_actable_modifiers_typed.push(found_entry);
      }
      switch (actable_type) {
        case "contact":
          found_entry.contact = true;
          break;
        case "apart":
          found_entry.apart = true;
          break;
        default:
          console.error("Invalid type");
          break;
      }
      this.update({
        "system.usable_actable_modifiers_typed":
          new_usable_actable_modifiers_typed,
      });
    }
  }

  disableActableModifier(action_modifier_id, actable_type = undefined) {
    if (action_modifier_id === undefined) {
      console.warn(
        `Invalid action_modifier_id given for handling: '${action_modifier_id}'`,
      );
      return;
    }

    if (actable_type === undefined) {
      const new_usable_actable_modifiers = foundry.utils.deepClone(
        this.system.usable_actable_modifiers,
      );
      if (!this.system.usable_actable_modifiers.includes(action_modifier_id)) {
        console.warn(
          `Removal error: action_modifier_id '${action_modifier_id}' not present in list of item ${this._id}`,
        );
        return;
      }
      new_usable_actable_modifiers.splice(
        new_usable_actable_modifiers.indexOf(action_modifier_id),
        1,
      );
      this.update({
        "system.usable_actable_modifiers": new_usable_actable_modifiers,
      });
    } else {
      const new_usable_actable_modifiers_typed = foundry.utils.deepClone(
        this.system.usable_actable_modifiers_typed,
      );
      let found_entry = new_usable_actable_modifiers_typed.find(
        (element) => element.uuid == action_modifier_id,
      );
      if (found_entry === undefined) {
        found_entry = {
          uuid: action_modifier_id,
          contact: false,
          apart: false,
        };
        new_usable_actable_modifiers_typed.push(found_entry);
      }
      switch (actable_type) {
        case "contact":
          found_entry.contact = false;
          break;
        case "apart":
          found_entry.apart = false;
          break;
        default:
          console.error("Invalid type");
          break;
      }
      this.update({
        "system.usable_actable_modifiers_typed":
          new_usable_actable_modifiers_typed,
      });
    }
  }

  getAvailableActableModifiers(skill_path) {
    return utils.ruleset.item.getActableModifiersAvailable(this, skill_path);
  }

  isLimitationUsable() {
    return (
      this.system.limitation.regain_type === "permanent" ||
      this.system.limitation.usage_left > 0
    );
  }

  async takeOneLimitationUse() {
    if (
      [
        "weapon",
        "kit",
        "armor",
        "feature",
        "technique",
        "incantatory-addition",
        "action",
        "opportunity",
      ].includes(this.type)
    ) {
      if (this.system.limitation.regain_type != "permanent") {
        await this.update({
          "system.limitation.usage_left": this.system.limitation.usage_left - 1,
        });
      }
    }
  }

  getSavesAsked() {
    switch (this.type) {
      case "weapon":
      case "armor":
      case "kit":
      case "technique":
      case "incantatory-addition":
      case "spell":
      case "opportunity":
      case "action":
        return utils.ruleset.item.getSavesAsked(this);
      default:
        return [];
    }
  }

  getAlterations(skill_paths) {
    const item_with_alterations = [
      "kit",
      "armor",
      "weapon",
      "feature",
      "technique",
      "incantatory-addition",
    ];
    if (!item_with_alterations.includes(this.type)) return [];
    switch (this.type) {
      case "kit":
      case "armor":
      case "weapon":
      case "feature":
        return this.system.skill_alterations
          .filter((skill_alteration) =>
            skill_paths.includes(skill_alteration.associated_skill),
          )
          .map((skill_alteration) => {
            let result = {
              dos_mod: skill_alteration.dos_mod,
              adv_amount: skill_alteration.adv_amount,
              disadv_amount: skill_alteration.disadv_amount,
              is_danger: skill_alteration.is_danger,
            };
            return result;
          });
      case "technique":
      case "incantatory-addition":
        return [this.system.alteration];
      default:
        return [];
    }
  }

  async applyTimePhase(time_phase_type) {
    const item_with_time_limitation = [
      "feature",
      "technique",
      "incantatory-addition",
      "action",
      "opportunity",
      "spell",
      "kit",
      "armor",
      "weapon",
    ];
    if (!item_with_time_limitation.includes(this.type)) return [];
    let changelog_messages = [];
    if (this.type == "weapon" && this.system.keywords.sharpened > 0) {
      changelog_messages.push(
        game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
          type:
            this.name +
            " - " +
            game.i18n.localize(
              this.system.schema.fields.keywords.fields.sharpened.label,
            ),
          previous: this.system.keywords.sharpened,
          new: 0,
        }),
      );
      await this.update({
        "system.keywords.sharpened": 0,
      });
    }
    if (this.type != "spell") {
      if (time_phase_type !== this.system.limitation.regain_type)
        return changelog_messages;
      if (this.system.limitation.usage_left >= this.system.limitation.usage_max)
        return changelog_messages;

      changelog_messages.push(
        game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
          type: this.name,
          previous: this.system.limitation.usage_left,
          new: this.system.limitation.usage_max,
        }),
      );

      await this.update({
        "system.limitation.usage_left": this.system.limitation.usage_max,
      });
    } else {
      let new_supplementaries_list = this.system.supplementaries_list;
      for (let [
        idx,
        supplementary,
      ] of this.system.supplementaries_list.entries()) {
        if (time_phase_type !== supplementary.limitation.regain_type) continue;
        if (
          supplementary.limitation.usage_left >=
          supplementary.limitation.usage_max
        )
          continue;

        let supp_name =
          supplementary.name === ""
            ? game.i18n.format("ATORIA.Chat_message.Spell.Supplementary_name", {
                key: idx,
              })
            : supplementary.name;

        changelog_messages.push(
          game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
            type: `${this.name} - ${supp_name}`,
            previous: supplementary.limitation.usage_left,
            new: supplementary.limitation.usage_max,
          }),
        );

        new_supplementaries_list[idx].limitation.usage_left =
          supplementary.limitation.usage_max;
      }
      await this.update({
        "system.supplementaries_list": new_supplementaries_list,
      });
    }
    return changelog_messages;
  }

  getAssociatedSkills(forced_martial_type = undefined) {
    if (this.type == "spell")
      return [
        {
          mastery: this.system.mastery,
          success: this.system.success,
          critical_success_amount: this.system.critical_success,
          critical_fumble_amount: this.system.critical_fumble,
          label: this.name,
          path: "",
          wanted_path: "",
          proper_label: this.name,
          type: "spell",
        },
      ];
    if (this.type == "action" && this.system.associated_skill == "") {
      return [
        {
          label: this.name,
          path: "",
          wanted_path: "",
          proper_label: this.name,
          type: "action",
        },
      ];
    }

    let skills = [];
    if (this.type == "opportunity")
      skills = [
        this.actor.getSkillFromPath(
          utils.ruleset.character.OPPORTUNITY_SKILL_PATH,
        ),
      ];

    if (this.type == "weapon") {
      skills.push(
        ...utils.ruleset.item.getApplicableWeaponSkillFromKnowledge(
          this.actor,
          this,
          forced_martial_type,
        ),
      );
    } else if (
      this.system.associated_skill != undefined &&
      this.system.associated_skill != ""
    ) {
      skills.push(this.actor.getSkillFromPath(this.system.associated_skill));
    }

    return skills.filter((skill) => skill != undefined);
  }

  getSupplementaries() {
    if (this.type != "spell") return [];
    return this.system.supplementaries_list;
  }

  async takeOneSupplementaryUse(supp_id) {
    if (this.type != "spell") return;
    let supplementaries_list = this.system.supplementaries_list;
    let supp = supplementaries_list.at(supp_id);
    if (supp == undefined) return;

    if (supp.limitation.regain_type != "permanent") {
      supp.limitation.usage_left -= 1;
    }
    await this.update({
      "system.supplementaries_list": supplementaries_list,
    });
  }

  async fillSkillWithUsableData(skill_data) {
    skill_data.usable_keywords = await utils.get_usable_keywords(
      this.actor,
      this,
      skill_data.path,
    );
    skill_data.usable_perks = utils.get_usable_perks_for_skill(
      this.actor,
      skill_data.path,
    );
    skill_data.usable_supplementaries = this.getSupplementaries().map(
      (supp_data, idx) => {
        supp_data.id = idx;
        supp_data.systemFields = this.system.schema.getField(
          "supplementaries_list",
        ).element.fields;
        return supp_data;
      },
    );
  }

  _getEffectForSkillPath(skill_path_used) {
    if (this.type == "weapon") {
      let skills_path = skill_path_used.split("///");
      let martial_path = skills_path[0];
      let weapon_path = skills_path[1];
      switch (martial_path) {
        case utils.ruleset.character.MARTIAL_APART_PATH: {
          if (weapon_path == utils.ruleset.character.ENCHANTED_SKILL_PATH) {
            // Foca effect needed
            return [
              model_utils.rollFieldToEffect(this.system.focuser_damage_roll),
            ];
          }
        }
      }
      // base effect needed
      return [model_utils.rollFieldToEffect(this.system.damage_roll)];
    }
    return this.get_effect();
  }

  async rollAction(forced_martial_type = undefined) {
    const action_item_types = ["weapon", "action", "spell", "opportunity"];
    if (!action_item_types.includes(this.type)) {
      if (["feature"].includes(this.type)) {
        await this.takeOneLimitationUse();
        const speaker = ChatMessage.getSpeaker({ actor: this.actor });
        console.debug(speaker);
        ChatMessage.create({
          speaker: speaker,
          whisper: [game.user.id],
          blind: false,
          content: game.i18n.format("ATORIA.Chat_message.Used.UseX", {
            character: this.actor.name,
            thing: this.name,
          }),
        });
      }
      return;
    }

    let roll_label = this.name;

    let skills = this.getAssociatedSkills(forced_martial_type);

    if (skills.length != 0) {
      for (const skill_data of skills) {
        await this.fillSkillWithUsableData(skill_data);
      }
    }

    if (this.type == "weapon") {
      if (forced_martial_type == undefined) {
        return [];
      }
      let forced_martial_type_path = undefined;
      switch (forced_martial_type) {
        case "contact":
          forced_martial_type_path =
            utils.ruleset.character.MARTIAL_CONTACT_PATH;
          break;
        case "apart":
          forced_martial_type_path = utils.ruleset.character.MARTIAL_APART_PATH;
          break;
      }

      let martial_skill = this.actor.getSkillFromPath(forced_martial_type_path);
      await this.fillSkillWithUsableData(martial_skill);

      skills = skills.map((skill) =>
        utils.ruleset.item.getFinalSkillDataFromKnowledgeAndWeapon(
          martial_skill,
          skill,
        ),
      );

      roll_label = game.i18n.localize(martial_skill.label) + " - " + roll_label;
    }

    if (["spell", "weapon", "action"].includes(this.type)) {
      for (const skill_data of skills) {
        skill_data.usable_act_mod = this.getAvailableActableModifiers(
          skill_data.wanted_path,
        );
      }
    }

    // Get roll parameters
    let roll_parameters = await AtoriaRollDialog.ask({
      actor_uuid: this.actor.uuid,
      roll_label: roll_label,
      skills: skills,
      weapon: this.type === "weapon" ? this : undefined,
      spell: this.type === "spell" ? this : undefined,
    });

    if (roll_parameters === null) return;

    if (["spell", "action"].includes(this.type)) {
      roll_parameters.saves_asked.push(...this.system.saves_asked);
    }

    // Create message roll
    let roll_data = utils.get_roll_data(
      roll_parameters,
      roll_parameters.roll_data.path,
    );
    roll_data.title = roll_label;

    let effects_data = this._getEffectForSkillPath(
      roll_parameters.roll_data.wanted_path,
    );
    effects_data.push(...utils.get_effects_data(roll_parameters));

    let critical_effects_data = this.get_critical_effect();
    critical_effects_data.push(
      ...utils.get_critical_effects_data(roll_parameters),
    );

    let used_perks_data = {
      keywords: {
        length: roll_parameters.used_keywords.length,
        description: (
          await Promise.all(
            roll_parameters.used_keywords.map(
              async (keyword) =>
                await this.actor.getKeywordTooltipHTML(keyword),
            ),
          )
        ).join(""),
      },
      supplementaries: {
        length: roll_parameters.used_supplementaries.length,
        description: (
          await Promise.all(
            roll_parameters.used_supplementaries.map(
              async (supplementary) =>
                await foundry.applications.handlebars.renderTemplate(
                  CONFIG.ATORIA.ITEM_TOOLTIP_TEMPLATES["supplementary"],
                  {
                    supplementary: supplementary,
                    systemFields:
                      this.system.schema.fields.supplementaries_list.element
                        .fields,
                  },
                ),
            ),
          )
        ).join(""),
      },
      act_mod: {
        length: 0,
        description: "",
      },
      feature: {
        length: 0,
        description: "",
      },
    };
    for (let item of roll_parameters.used_perks) {
      if (item.type === "feature") {
        used_perks_data["feature"].length += 1;
        used_perks_data["feature"].description += await item.getTooltipHTML();
      } else if (["technique", "incantatory-addition"].includes(item.type)) {
        used_perks_data["act_mod"].length += 1;
        used_perks_data["act_mod"].description += await item.getTooltipHTML();
      } else if (["weapon", "armor", "kit"].includes(item.type)) {
        used_perks_data["feature"].length += 1;
        used_perks_data["feature"].description += await item.getTooltipHTML();
      } else {
        console.error("Unknown type found in used_perks");
      }
    }
    let used_perks = [];
    if (used_perks_data.keywords.length !== 0) {
      used_perks.push({
        name: game.i18n.format("ATORIA.Chat_message.Used.Keywords", {
          amount: used_perks_data.keywords.length,
        }),
        description: used_perks_data.keywords.description,
      });
    }
    if (used_perks_data.supplementaries.length !== 0) {
      used_perks.push({
        name: game.i18n.format("ATORIA.Chat_message.Used.Supplementaries", {
          amount: used_perks_data.supplementaries.length,
        }),
        description: used_perks_data.supplementaries.description,
      });
    }
    if (used_perks_data.act_mod.length !== 0) {
      used_perks.push({
        name: game.i18n.format("ATORIA.Chat_message.Used.ActableModifiers", {
          amount: used_perks_data.act_mod.length,
        }),
        description: used_perks_data.act_mod.description,
      });
    }
    if (used_perks_data.feature.length !== 0) {
      used_perks.push({
        name: game.i18n.format("ATORIA.Chat_message.Used.Features", {
          amount: used_perks_data.feature.length,
        }),
        description: used_perks_data.feature.description,
      });
    }
    let system_data = {
      used_perks: used_perks,
      saves_asked: utils.get_asked_saves(roll_parameters).map((skill_path) => {
        let skill_path_parts = skill_path.split(".");
        skill_path_parts.shift();
        let skill_label =
          utils.ruleset.character.getSkillLabel(skill_path_parts);
        return {
          skill_path: skill_path,
          name: skill_label,
        };
      }),
    };

    if (roll_data.success_value != undefined) {
      utils.ruleset.item.applyRollDataRules(this, roll_data);

      roll_data.amount_of_roll = roll_parameters.amount_of_roll;
      let rolls = await utils.create_rolls_with_effect(
        this,
        roll_data,
        effects_data,
        critical_effects_data,
      );

      system_data.title = this.name;
      system_data.success_value = rolls[0]._success_value;
      system_data.mastery = rolls[0]._mastery;
      system_data.tooltip = this.descriptive_tooltip;
      system_data.recap_content = await utils.get_recap_content(rolls);
      let flavor = await foundry.applications.handlebars.renderTemplate(
        CONFIG.ATORIA.CHAT_MESSAGE_PARTIALS["roll_flavor"],
        {
          adv_disadv_string: rolls[0].adv_disadv_string,
          luck_applied: rolls[0].luck_applied,
          dos_mod: rolls[0].dos_mod,
          aiming_type: roll_data.aiming_type,
          is_danger: rolls[0].is_danger,
        },
      );
      if (!flavor?.trim()) {
        flavor = undefined;
      } else {
        flavor =
          '<label class="atoria-alteration-label">' + flavor + "</label><hr/>";
      }

      for (let i = 0; i < (roll_parameters.amount_of_roll ?? 1); i++) {
        let main_roll_is_success = rolls[i].is_success;
        let main_roll_is_critical_fumble = rolls[i].is_critical_failure;
        if (main_roll_is_success || main_roll_is_critical_fumble) {
          for (let supp of roll_parameters.used_supplementaries) {
            for (let j = 0; j < supp.cumul; j++) {
              await this.takeOneSupplementaryUse(supp.id);
            }
          }
        }
      }

      await utils.chat_message_from_roll(
        this,
        roll_parameters.message_mode,
        flavor,
        rolls,
        system_data,
      );
    } else {
      let rolls = await utils.create_simple_effect_rolls(effects_data);
      system_data.title = this.name;
      system_data.tooltip = this.descriptive_tooltip;
      await utils.chat_message_from_non_roll(
        this,
        roll_parameters.message_mode,
        roll_data.aiming_type == undefined
          ? ""
          : game.i18n.localize("ATORIA.Chat_message.Dice.Aiming_type") +
              " : " +
              game.i18n.localize(roll_data.aiming_type),
        rolls,
        system_data,
      );
    }

    // Consume resource used

    for (let i = 0; i < (roll_parameters.amount_of_roll ?? 1); i++) {
      for (let keyword of roll_parameters.used_keywords) {
        await this.actor.takeOneKeywordUse(keyword);
      }
      for (let perk_item of roll_parameters.used_perks) {
        await perk_item.takeOneLimitationUse();
      }

      if (["action", "opportunity"].includes(this.type)) {
        await this.takeOneLimitationUse();
      }
    }

    this.actor?.update({
      "system.luck":
        this.actor?.system.luck -
        roll_parameters.roll_data.luck_applied *
          (roll_parameters.amount_of_roll ?? 1),
    });

    // ----------------------------------------
    // ----------------------------------------
    // ----------------------------------------

    // const used_ressources = await utils.itemRollDialog(this);
    // if (used_ressources === null) return;

    // for (let keyword of used_ressources.used_keywords) {
    //   this.actor.takeOneKeywordUse(keyword);
    // }

    // for (let feature_uuid of used_ressources.used_features) {
    //   let feature = fromUuidSync(feature_uuid);
    //   feature.takeOneLimitationUse();
    // }
    // if (Object.keys(used_ressources.used_supplementaries).length != 0) {
    //   let supplementaries_list = this.system.supplementaries_list;
    //   for (let [supplementary_idx, amount] of Object.entries(
    //     used_ressources.used_supplementaries,
    //   )) {
    //     let supplementary = supplementaries_list[supplementary_idx];
    //     if (supplementary.limitation.regain_type != "permanent") {
    //       supplementary.limitation.usage_left -= 1;
    //     }
    //   }
    //   this.update({
    //     "system.supplementaries_list": supplementaries_list,
    //   });
    // }
    // for (let actable_modifier_uuid of used_ressources.used_actable_modifiers) {
    //   let actable_modifier = fromUuidSync(actable_modifier_uuid);
    //   actable_modifier.takeOneLimitationUse();
    // }

    // this.takeOneLimitationUse();

    // this.actor?.update({
    //   "system.luck": this.actor.system.luck - used_ressources.luck,
    // });
  }

  async getTooltipHTML() {
    return await foundry.applications.handlebars.renderTemplate(
      CONFIG.ATORIA.ITEM_TOOLTIP_TEMPLATES[this.type],
      {
        item: this,
        systemFields: this.system.schema.fields,
      },
    );
  }

  get_effect() {
    const item_with_effect = [
      "spell",
      "feature",
      "technique",
      "incantatory-addition",
      "action",
      "opportunity",
    ];
    if (item_with_effect.includes(this.type)) {
      const matches = this.system.effect.matchAll(
        /\[\[(.*?)]{2,3}(?:{([^}]+)})?/gi,
      );
      let effects = [];
      for (const match of Array.from(matches)) {
        effects.push({
          flavor: match[2],
          formula: match[1],
        });
      }
      return effects;
    }
    return [];
  }

  get_critical_effect() {
    const item_with_critical_effect = [
      "spell",
      "weapon",
      "feature",
      "technique",
      "incantatory-addition",
    ];
    if (item_with_critical_effect.includes(this.type)) {
      const matches = this.system.critical_effect.matchAll(
        /\[\[(.*?)]{2,3}(?:{([^}]+)})?/gi,
      );
      let effects = [];
      for (const match of Array.from(matches)) {
        effects.push({
          flavor: match[2],
          formula: match[1],
        });
      }
      return effects;
    }
    return [];
  }

  getKeywordRecap() {
    let keywords_recap = {
      list: "",
      list_data: [],
      has_preserve: false,
      has_reserve: false,
    };
    if (
      [
        "feature",
        "action",
        "opportunity",
        "spell",
        "technique",
        "incantatory-addition",
      ].includes(this.type)
    ) {
      return keywords_recap;
    }

    const active_keywords = Array.from(
      utils.ruleset.item.getActiveKeywords(this),
    );
    let keywords_list = [];
    let keywords_list_data = [];
    const special_keyword = ["preserve", "reserve", "direct", "sly"];
    for (const keyword of active_keywords) {
      if (special_keyword.includes(keyword)) {
        switch (keyword) {
          case "preserve":
            keywords_recap.has_preserve = true;
            break;
          case "reserve":
            keywords_recap.has_reserve = true;
            break;
          case "sly":
            keywords_list.push(
              utils.ruleset.keywords.get_localized_name(
                keyword,
                this.system.keywords[keyword],
              ),
            );
            keywords_list_data.push({
              label:
                utils.ruleset.keywords.get_localized_name(
                  keyword,
                  this.system.keywords[keyword],
                ) +
                " " +
                this.system.keywords["sly_amount"],
              description: utils.ruleset.keywords.get_description(
                keyword,
                this.system.keywords[keyword],
              ),
            });
            break;
          case "direct":
            keywords_list.push(
              utils.ruleset.keywords.get_localized_name(
                "direct",
                this.system.keywords.direct,
              ),
            );
            keywords_list_data.push({
              label: utils.ruleset.keywords.get_localized_name(
                "direct",
                this.system.keywords.direct,
              ),
              description: utils.ruleset.keywords.get_description(
                "direct",
                this.system.keywords.direct,
              ),
            });
            break;
        }
      } else {
        keywords_list.push(
          utils.ruleset.keywords.get_localized_name(
            keyword,
            this.system.keywords[keyword],
          ),
        );
        keywords_list_data.push({
          label: utils.ruleset.keywords.get_localized_name(
            keyword,
            this.system.keywords[keyword],
          ),
          description: utils.ruleset.keywords.get_description(
            keyword,
            this.system.keywords[keyword],
          ),
        });
      }
    }
    keywords_recap.list = keywords_list.join(", ");
    keywords_recap.list_data = keywords_list_data;
    return keywords_recap;
  }

  onChatButton(data) {
    console.log("Item");
    console.dir(data);
  }
}
