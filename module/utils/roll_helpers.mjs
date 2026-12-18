import * as utils from "../utils/module.mjs";
import * as model_helper from "../models/helpers.mjs";
import AtoriaDOSRoll from "../rolls/atoria_dos_roll.mjs";

export function makeTimeLimitationForKeyword(keyword_effect) {
  let limit_remaining = keyword_effect.limit_remaining ?? 0;
  if (keyword_effect.id == "direct") {
    limit_remaining =
      keyword_effect.limit_remaining[keyword_effect.direct_type] ?? 0;
  }
  return {
    regain_type: keyword_effect.limit_amount != 0 ? "combat" : "permanent",
    usage_left: limit_remaining,
    usage_max: keyword_effect.limit_amount ?? 0,
  };
}

export async function get_related_status_effects(actor, item, skill_path) {
  let related_status_effects = [];

  for (const status of actor.statuses) {
    let roll_effect = utils.ruleset.general.get_roll_effect_for_status(
      actor.type,
      status,
      item,
      skill_path,
    );
    if (roll_effect != undefined) {
      roll_effect["systemFields"] = {
        alteration: model_helper.defineSkillAlteration(),
      };
      let status_data = foundry.utils.deepClone(CONFIG.statusEffects[status]);
      status_data["roll_effect"] = roll_effect;
      related_status_effects.push(status_data);
    }
  }

  return related_status_effects;
}

export async function get_usable_keywords(actor, item, skill_path) {
  if (skill_path == undefined) return [];
  return utils.ruleset.character.getSkillAssociatedKeywordsEffects(
    actor,
    item,
    skill_path,
  );
}

export function get_usable_perks_for_skill(actor, skill_path) {
  if (skill_path == undefined) return [];
  let available_features =
    actor.getAssociatedFeature_n_ItemAlterations(skill_path);

  available_features.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return available_features;
}

export function get_asked_saves(roll_parameters) {
  let saves_asked = roll_parameters.used_perks.map((item_perk) => {
    return item_perk.getSavesAsked();
  });
  saves_asked.push(...(roll_parameters.saves_asked ?? []));
  saves_asked = [...new Set(saves_asked.flat())];
  return saves_asked;
}
export function get_roll_data(roll_parameters, skill_path) {
  if (skill_path == undefined) {
    return {};
  }
  let skill_paths = skill_path.includes("///")
    ? skill_path.split("///")
    : [skill_path];
  for (let status_data of roll_parameters.related_status_effects) {
    let alterations = [status_data.roll_effect.alteration].map(
      (skill_alteration) => {
        let result = {
          dos_mod: skill_alteration.dos_mod,
          adv_amount: skill_alteration.adv_amount,
          disadv_amount: skill_alteration.disadv_amount,
          is_danger: skill_alteration.is_danger,
        };
        return result;
      },
    );
    utils.applyAlterationsToRollConfig(roll_parameters.roll_data, alterations);
  }
  for (let keyword_data of roll_parameters.used_keywords) {
    let alterations = keyword_data.skill_alterations
      .filter((skill_alteration) =>
        skill_paths.some((path) =>
          skill_alteration.associated_skill.startsWith(path),
        ),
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
    utils.applyAlterationsToRollConfig(roll_parameters.roll_data, alterations);
  }
  for (let item_perk of roll_parameters.used_perks) {
    utils.applyAlterationsToRollConfig(
      roll_parameters.roll_data,
      item_perk.getAlterations(skill_paths),
    );
  }

  for (let supp_data of roll_parameters.used_supplementaries) {
    let alterations = [supp_data.skill_alteration].map((skill_alteration) => {
      let result = {
        dos_mod: skill_alteration.dos_mod,
        adv_amount: skill_alteration.adv_amount,
        disadv_amount: skill_alteration.disadv_amount,
        is_danger: skill_alteration.is_danger,
      };
      return result;
    });
    for (let i = 0; i < supp_data.cumul; i++) {
      utils.applyAlterationsToRollConfig(
        roll_parameters.roll_data,
        alterations,
      );
    }
  }
  return roll_parameters.roll_data;
}

export function extract_effect_from_string(str) {
  const matches = str.matchAll(/\[\[(.*?)]{2,3}(?:{([^}]+)})?/gi);
  let effects = [];
  for (const match of Array.from(matches)) {
    effects.push({
      flavor: match[2],
      formula: match[1],
    });
  }
  return effects;
}

export function get_effects_data(roll_parameters) {
  let effects = [];
  for (let status_data of roll_parameters.related_status_effects) {
    effects.push(...extract_effect_from_string(status_data.roll_effect.effect));
  }
  for (let item_perk of roll_parameters.used_perks) {
    effects.push(...item_perk.get_effect());
  }
  for (let keyword_data of roll_parameters.used_keywords) {
    let keyword_effects = extract_effect_from_string(keyword_data.effect);
    effects.push(...keyword_effects);
  }
  for (let supp of roll_parameters.used_supplementaries) {
    let supp_effects = extract_effect_from_string(supp.effect).map((effect) => {
      effect["formula"] =
        effect["formula"] + ("+ " + effect["formula"]).repeat(supp.cumul - 1);
      return effect;
    });
    effects.push(...supp_effects);
  }
  return effects;
}
export function get_critical_effects_data(roll_parameters) {
  let effects = [];
  for (let item_perk of roll_parameters.used_perks) {
    effects.push(...item_perk.get_critical_effect());
  }
  return effects;
}

export async function get_recap_content(rolls) {
  let dos_roll = rolls.filter((roll) => roll instanceof AtoriaDOSRoll);
  if (dos_roll.length <= 1) return "";

  let failed_rolls = dos_roll.filter((roll) => !roll.is_success);
  let amount_of_failure = failed_rolls.length;
  let amount_of_critical_failure = failed_rolls.filter(
    (roll) => roll.is_critical_failure,
  ).length;

  let succeed_rolls = dos_roll.filter((roll) => roll.is_success);
  let amount_of_success = succeed_rolls.length;
  let amount_of_critical_success = succeed_rolls.filter(
    (roll) => roll.is_critical_success,
  ).length;
  let dr_cumul = succeed_rolls.reduce(
    (acc, roll) => acc + roll.degree_of_success,
    0,
  );

  return await foundry.applications.handlebars.renderTemplate(
    CONFIG.ATORIA.CHAT_MESSAGE_PARTIALS["recap_content"],
    {
      amount_of_success,
      amount_of_critical_success,
      amount_of_failure,
      amount_of_critical_failure,
      dr_cumul,
    },
  );
}

export async function createItemMacro(data, slot) {
  const item = await Item.implementation.fromDropData(data);
  if (!item?.actor) {
    return ui.notifications.warn(
      "You can only create macro buttons for owned items.",
    );
  }

  if (!["action", "spell", "opportunity", "feature"].includes(item.type)) {
    return;
  }

  const command = `game.atoria.rollItem("${item.uuid}");`;
  let macro = game.macros.find(
    (m) => m.name === item.name && m.type == "script" && m.command === command,
  );

  if (!macro) {
    macro = await Macro.create({
      name: item.name,
      type: "script",
      img: item.img,
      command,
      flags: {},
    });
  }

  await game.user.assignHotbarMacro(macro, slot);
}

export function roll_item(item_uuid) {
  const item = fromUuidSync(item_uuid);
  if (
    item != null &&
    ["action", "spell", "opportunity", "feature"].includes(item.type)
  ) {
    item.rollAction();
  }
}
