import { itemRollDialog } from "./helpers.mjs";
import { default as default_values } from "./default-values.mjs";
import { buildLocalizeString } from "../utils/atoria-lang.mjs";
import * as models_settings from "../models/settings.mjs";
import * as roll_helpers from "../utils/roll_helpers.mjs";

// TODO: NPC check lancement arme distant focalisatrice => Affiche distant | Distant au lieu de Enchantée | Arc
// FIX: NPC: distant - les armes de contact on leur techniques de base en toute circonstance /!\ Tenter de mettre full path in skill retrieved to se if fix it without breaking

import {
  defineAlteration,
  defineTimePhaseLimitation,
} from "../models/helpers.mjs";
import { ruleset } from "./module.mjs";

const RULESET = {};

RULESET["general"] = class GeneralRuleset {
  static getTimePhasesTypeToApply(time_phase_type) {
    const time_phases_type_to_apply = [];
    switch (time_phase_type) {
      case "combat":
        time_phases_type_to_apply.push("combat");
        break;
      case "sleep": // also a rest
        time_phases_type_to_apply.push("sleep");
      case "rest":
        time_phases_type_to_apply.push("rest");
        break;
      case "long-moon": // also a short-moon
        time_phases_type_to_apply.push("long-moon");
      case "short-moon":
        time_phases_type_to_apply.push("short-moon");
        break;
    }
    return time_phases_type_to_apply;
  }

  static seconds_from_time_cost(time_cost) {
    let sec_amount = time_cost.second_amount;
    switch (time_cost.main_type) {
      case "second":
        sec_amount += time_cost.main_amount;
        break;
      case "turn":
        sec_amount += time_cost.main_amount * 5;
        break;
      case "round":
        sec_amount += time_cost.main_amount * 6;
        break;
      case "minute":
        sec_amount += time_cost.main_amount * 60;
        break;
      case "hour":
        sec_amount += time_cost.main_amount * 360;
        break;
    }
    return sec_amount;
  }

  static time_cost_from_seconds(seconds) {
    let main_amount = 0;
    let main_type = "second";
    let seconds_left = 0;
    if (seconds >= 360) {
      main_amount = Math.floor(seconds / 360);
      main_type = "hour";
      seconds_left = seconds % 360;
    } else if (seconds >= 60) {
      main_amount = Math.floor(seconds / 60);
      main_type = "minutes";
      seconds_left = seconds % 60;
    } else if (seconds >= 6) {
      main_amount = Math.floor(seconds / 6);
      main_type = "round";
      seconds_left = seconds % 6;
    } else if (seconds >= 5) {
      main_amount = Math.floor(seconds / 5);
      main_type = "turn";
      seconds_left = seconds % 5;
    } else {
      seconds_left = seconds;
    }

    return {
      main_amount: main_amount,
      main_type: main_type,
      second_amount: seconds_left,
    };
  }

  static add_cost(cost_a, cost_b) {
    let new_cost = {};
    for (const cost_type in cost_a) {
      if (["time", "material"].includes(cost_type)) {
        continue;
      }
      new_cost[cost_type] = cost_a[cost_type];
    }
    for (const cost_type in cost_b) {
      if (["time", "material"].includes(cost_type)) {
        continue;
      }
      if (cost_type in new_cost) {
        new_cost[cost_type] += cost_b[cost_type];
      } else {
        new_cost[cost_type] = cost_b[cost_type];
      }
    }
    new_cost["material"] = [
      cost_a["material"] || "",
      cost_b["material"] || "",
    ].filterJoin(",");

    new_cost["time"] = this.time_cost_from_seconds(
      this.seconds_from_time_cost(cost_a["time"]) +
        this.seconds_from_time_cost(cost_b["time"]),
    );

    return new_cost;
  }

  static getCostWeaponAttack(weapon_item, keywords_used = [], perks_used = []) {
    const cost_model = default_values.models.helpers.defineCostField();
    let attack_cost = cost_model.getInitialValue();
    attack_cost.time.second_amount = 3;
    attack_cost.stamina = 1;
    const weapon_keywords = weapon_item.system.keywords;
    if (weapon_keywords.two_handed == 1) {
      attack_cost.time.second_amount += 1;
    }

    for (const keyword_effect of keywords_used) {
      if (keyword_effect.id == "direct") {
        let direct_cost = cost_model.getInitialValue();
        direct_cost.time.second_amount = -1;
        attack_cost = this.add_cost(attack_cost, direct_cost);
      }
    }

    for (const perk of perks_used) {
      if (perk.system.cost != undefined) {
        attack_cost = this.add_cost(attack_cost, perk.system.cost);
      }
    }

    return attack_cost;
  }

  static getCostSpell(spell_item, supp_used = [], perks_used = []) {
    let spell_cost = spell_item.system.cost;

    for (const supp of supp_used) {
      for (let i = 0; i < supp.cumul; i++) {
        spell_cost = this.add_cost(spell_cost, supp.cost);
      }
    }
    for (const perk of perks_used) {
      if (perk.system.cost != undefined) {
        spell_cost = this.add_cost(spell_cost, perk.system.cost);
      }
    }

    return spell_cost;
  }

  static getVersatileEffect() {
    return (
      "[[1]]{" +
      game.i18n.localize("ATORIA.Ruleset.Keywords_effect.Versatile") +
      "}"
    );
  }

  static _is_skill_path_from_type(skill_type, skill_path) {
    return skill_path.startsWith(skill_type);
  }

  static _is_skill_path_matching_full_path(wanted_path, skill_path) {
    return skill_path.startsWith(wanted_path);
  }

  static _is_attack(item) {
    if (item == undefined) return false;
    switch (item.type) {
      case "weapon":
        return true;
      case "spell":
        return item.system.markers.is_attack;
    }
    return false;
  }

  static get_roll_effect_for_status(actor_type, status, item, skill_path) {
    switch (status) {
      case "hungry":
      case "dehydrated":
        if (
          this._is_skill_path_from_type(
            ruleset.character.COMBAT_SKILLS,
            skill_path,
          ) ||
          this._is_skill_path_from_type(
            ruleset.character.PHYSICAL_SKILLS,
            skill_path,
          )
        ) {
          return {
            effect: "",
            conditionnal: false,
            alteration: {
              associated_skill: "",
              dos_mod: -1,
              adv_amount: 0,
              disadv_amount: 0,
              danger: false,
            },
          };
        }
        break;
      case "brutal":
        if (
          this._is_skill_path_from_type(
            ruleset.character.COMBAT_SKILLS,
            skill_path,
          )
        ) {
          return {
            effect: "[[+1]]{Dégât Arme}",
            conditionnal: false,
            alteration: {
              dos_mod: 0,
              adv_amount: 0,
              disadv_amount: 0,
              danger: false,
            },
          };
        }
        break;
      case "shocked":
      case "drunk":
      case "tired":
        return {
          effect: "",
          conditionnal: false,
          alteration: {
            dos_mod: -1,
            adv_amount: 0,
            disadv_amount: 0,
            danger: false,
          },
        };
      case "numb":
        if (this._is_attack(item)) {
          return {
            effect: "",
            conditionnal: true,
            alteration: {
              dos_mod: -1,
              adv_amount: 0,
              disadv_amount: 0,
              danger: false,
            },
          };
        }
        break;
      case "immobilised":
        if (
          this._is_skill_path_matching_full_path(
            actor_type == "non-player-character"
              ? ruleset.character.REFLEX_CATEGORY_SKILL_PATH
              : ruleset.character.DODGE_SKILL_PATH,
            skill_path,
          )
        ) {
          return {
            effect: "",
            conditionnal: actor_type == "non-player-character",
            alteration: {
              dos_mod: 0,
              adv_amount: 0,
              disadv_amount: 1,
              danger: false,
            },
          };
        }
        break;
      case "incited":
        return {
          effect: "",
          conditionnal: true,
          alteration: {
            dos_mod: -1,
            adv_amount: 0,
            disadv_amount: 0,
            danger: false,
          },
        };
      case "seduced":
        if (!(
          this._is_skill_path_matching_full_path(
            actor_type == "non-player-character"
              ? ruleset.character.REFLEX_CATEGORY_SKILL_PATH
              : ruleset.character.DODGE_SKILL_PATH,
            skill_path,
          ) ||
          this._is_skill_path_matching_full_path(
            actor_type == "non-player-character"
              ? ruleset.character.REFLEX_CATEGORY_SKILL_PATH
              : ruleset.character.PARRY_SKILL_PATH,
            skill_path,
          )
        )) {
          return {
            effect: "",
            conditionnal: true,
            alteration: {
              dos_mod: 0,
              adv_amount: 0,
              disadv_amount: 1,
              danger: false,
            },
          };
        }
        break;
      case "terrified":
        if (
          this._is_skill_path_matching_full_path(
            actor_type == "non-player-character"
              ? ruleset.character.REFLEX_CATEGORY_SKILL_PATH
              : ruleset.character.DODGE_SKILL_PATH,
            skill_path,
          ) ||
          this._is_skill_path_matching_full_path(
            actor_type == "non-player-character"
              ? ruleset.character.REFLEX_CATEGORY_SKILL_PATH
              : ruleset.character.PARRY_SKILL_PATH,
            skill_path,
          )
        ) {
          return {
            effect: "",
            conditionnal: false,
            alteration: {
              dos_mod: 0,
              adv_amount: 0,
              disadv_amount: 1,
              danger: false,
            },
          };
        }
        break;
    }
    return undefined;
  }
};

RULESET["character"] = class ActorRuleset {
  static OPPORTUNITY_SKILL_PATH = "system.skills.physical.reflex.opportuneness";
  static DODGE_SKILL_PATH = "system.skills.physical.reflex.dodge";
  static PARRY_SKILL_PATH = "system.skills.physical.reflex.parry";
  static REFLEX_CATEGORY_SKILL_PATH = "system.skills.physical.reflex";

  static SILENCE_SKILL_PATH = "system.skills.physical.slyness.silence";
  static STEALTH_SKILL_PATH = "system.skills.physical.slyness.stealth";

  static SIGHT_PERCEPTION_SKILL_PATH = "system.skills.perceptions.sight";
  static EARTING_PERCEPTION_SKILL_PATH = "system.skills.perceptions.earing";
  static SMELL_PERCEPTION_SKILL_PATH = "system.skills.perceptions.smell";
  static TASTE_PERCEPTION_SKILL_PATH = "system.skills.perceptions.taste";
  static INSTINCT_PERCEPTION_SKILL_PATH = "system.skills.perceptions.instinct";
  static MAGICE_PERCEPTION_SKILL_PATH = "system.skills.perceptions.magice";

  static FORCE_SKILL_PATH = "system.skills.physical.sturdiness.force";
  static TENACITY_SKILL_PATH = "system.skills.physical.sturdiness.tenacity";

  static WAND_SKILL_PATH = "system.skills.weapon.apart.wand";
  static ENCHANTED_SKILL_PATH = "system.skills.weapon.apart.enchanted";
  static FISTFIGHT_SKILL_PATH = "system.skills.weapon.contact.fist_fight";

  static MARTIAL_CONTACT_PATH = "system.knowledges.magic.martial.contact";
  static MARTIAL_APART_PATH = "system.knowledges.magic.martial.apart";

  static MARTIAL_CONTACT_WEAPON_PATH = "system.skills.weapon.contact";
  static MARTIAL_APART_WEAPON_PATH = "system.skills.weapon.apart";

  static COMBAT_SKILLS = "system.skills.weapon";
  static PHYSICAL_SKILLS = "system.skills.physical";

  static getSkillsTree(type) {
    switch (type) {
      case "non-player-character":
        return {
          perceptions: [
            "sight",
            "earing",
            "smell",
            "taste",
            "instinct",
            "magice",
          ],
          physical: [
            "agility",
            "athletic",
            "slyness",
            "environment",
            "reflex",
            "sturdiness",
          ],
          social: ["analyse", "charisma", "eloquence", "spirit", "trickery"],
          weapon: ["contact", "apart"],
        };
      case "player-character":
        return {
          perceptions: [
            "sight",
            "earing",
            "smell",
            "taste",
            "instinct",
            "magice",
          ],
          physical: {
            agility: ["balance", "dexterity"],
            athletic: ["hiking", "running", "jump"],
            slyness: ["silence", "stealth", "concealment"],
            environment: ["climbing", "nage", "fortitude"],
            reflex: ["dodge", "parry", "opportuneness"],
            sturdiness: ["force", "tenacity"],
          },
          social: {
            analyse: ["insight", "investigation"],
            charisma: ["intimidation", "presence", "seduction"],
            eloquence: ["persuasion", "calming", "negotiation"],
            spirit: ["will", "guarding"],
            trickery: ["acting", "lying", "provocation"],
          },
          weapon: {
            contact: [
              "fist_fight",
              "buckler",
              "rondache",
              "shield",
              "dagger",
              "seax",
              "sabre",
              "rapier",
              "long_sword",
              "bastard_sword",
              "staff",
              "spear",
              "trident",
              "guisarme",
              "bardiche",
              "sickle",
              "scythe",
              "battle_hatchet",
              "bearded_axe",
              "war_axe",
              "gestrox",
              "club",
              "hammer",
              "mallet",
              "flail",
              "morning_star",
              "pickaxe",
            ],
            apart: [
              "throwing_knife",
              "throwing_hatchet",
              "javelin",
              "short_bow",
              "composite_bow",
              "long_bow",
              "crossbow",
              "hand_crossbow",
              "wand",
              "enchanted",
            ],
          },
        };

      case "hero":
        return ["perceptions", "physical", "social", "weapon"];

      default:
        return {};
    }
  }

  static getSkillInitialSuccess(key) {
    switch (key) {
      case "sight":
        return 50;
      case "earing":
        return 50;
      case "smell":
        return 50;
      case "taste":
        return 50;
      case "instinct":
        return 25;
      case "magice":
        return 15;

      case "fist_fight":
      case "buckler":
      case "rondache":
      case "shield":
      case "dagger":
      case "seax":
      case "sabre":
      case "rapier":
      case "long_sword":
      case "bastard_sword":
      case "staff":
      case "spear":
      case "trident":
      case "guisarme":
      case "bardiche":
      case "sickle":
      case "scythe":
      case "battle_hatchet":
      case "bearded_axe":
      case "war_axe":
      case "gestrox":
      case "club":
      case "hammer":
      case "mallet":
      case "flail":
      case "morning_star":
      case "pickaxe":
      case "throwing_knife":
      case "throwing_hatchet":
      case "javelin":
      case "short_bow":
      case "composite_bow":
      case "long_bow":
      case "crossbow":
      case "hand_crossbow":
      case "wand":
      case "enchanted":
        return 0;
      default:
        return 10;
    }
  }

  static getSkillLabel(path_to_key) {
    let final_local_path = ["Ruleset", ...path_to_key, "Label"];
    return buildLocalizeString(...final_local_path);
  }

  static getKnowledgesTree(type) {
    switch (type) {
      case "non-player-character":
        return {
          craftmanship: [
            "alchemy",
            "artistic",
            "jewellery",
            "sewing",
            "cuisine",
            "cabinet-making",
            "forge",
            "engineering",
            "leatherworking",
          ],
          erudition: [
            "civilisation",
            "language",
            "medecine",
            "monstrology",
            "runic",
            "science",
            "strategy",
            "zoology",
          ],
          utilitarian: [
            "song-n-dance",
            "hunting",
            "construction",
            "dressage",
            "theft",
            "nature",
            "fishing",
            "transport",
          ],
          magic: [
            "martial",
            "air",
            "mental",
            "druidic",
            "water",
            "fire",
            "occult",
            "holy",
            "blood",
            "earth",
          ],
        };
      case "player-character":
        return {
          craftmanship: {
            alchemy: ["mixture", "transformation"],
            artistic: ["ceramic", "sculpture", "graphic"],
            jewellery: ["finery", "seaming", "glassware"],
            sewing: ["fashion", "domestic"],
            cuisine: ["meal", "baking"],
            "cabinet-making": ["gear", "woodworking"],
            forge: ["weaponry", "armoury", "goldsmithery"],
            engineering: ["mechanism", "siege"],
            leatherworking: ["tanning", "manufacture"],
          },
          erudition: {
            civilisation: game.settings
              .get("atoria", "civilisations")
              .map((elem) => elem.id),
            language: game.settings
              .get("atoria", "languages")
              .map((elem) => elem.id),
            medecine: ["treatment", "mortuary"],
            monstrology: game.settings
              .get("atoria", "monstrologies")
              .map((elem) => elem.id),
            runic: ["enchantment", "inscription", "tattoo"],
            science: ["astronomy", "geology", "mathematic"],
            strategy: ["battle", "expedition", "cartography"],
            zoology: game.settings
              .get("atoria", "zoologies")
              .map((elem) => elem.id),
          },
          utilitarian: {
            "song-n-dance": ["entertaining", "aesthetics", "instrument"],
            hunting: ["tracking", "cutting"],
            construction: ["masonry", "carpentry"],
            dressage: ["taming", "war"],
            theft: ["pickpocketing", "lock-picking", "cryptography"],
            nature: ["farming", "herbalist", "fungus"],
            fishing: ["bank", "high-sea"],
            transport: ["mounting", "land", "sea"],
          },
          magic: {
            martial: ["contact", "apart"],
            air: ["dazzling", "breeze", "lightning"],
            mental: ["kinetic", "illusion", "power", "enchanted"],
            druidic: ["astral", "solicitude", "changeforme", "mutation"],
            water: ["ablution", "source", "ice"],
            fire: ["torch", "ignition", "destruction"],
            occult: ["toxic", "curse", "ethereal", "necromancy"],
            holy: ["blessing", "piety", "glory", "purification"],
            blood: ["sacrifice", "puncture", "drain"],
            earth: ["bastion", "telluric", "metallic"],
          },
        };

      case "hero":
        return [
          "craftmanship.alchemy",
          "craftmanship.artistic",
          "craftmanship.jewellery",
          "craftmanship.sewing",
          "craftmanship.cuisine",
          "craftmanship.cabinet-making",
          "craftmanship.forge",
          "craftmanship.engineering",
          "craftmanship.leatherworking",

          "erudition.civilisation",
          "erudition.language",
          "erudition.medecine",
          "erudition.monstrology",
          "erudition.runic",
          "erudition.science",
          "erudition.strategy",
          "erudition.zoology",

          "utilitarian.song-n-dance",
          "utilitarian.hunting",
          "utilitarian.construction",
          "utilitarian.dressage",
          "utilitarian.theft",
          "utilitarian.nature",
          "utilitarian.fishing",
          "utilitarian.transport",

          "magic.martial",
          "magic.air",
          "magic.mental",
          "magic.druidic",
          "magic.water",
          "magic.fire",
          "magic.occult",
          "magic.holy",
          "magic.blood",
          "magic.earth",
        ];

      default:
        return {};
    }
  }

  static getKnowledgeLabel(path_to_key) {
    let knowledges_with_extenstion = [
      "civilisation",
      "language",
      "monstrology",
      "zoology",
    ];
    if (
      path_to_key.length == 4 &&
      knowledges_with_extenstion.includes(path_to_key[2])
    ) {
      switch (path_to_key[2]) {
        case "civilisation":
          return models_settings.KnowledgeArrayField.getKnowledgeLabelFromId(
            game.settings.get("atoria", "civilisations"),
            path_to_key[3],
          );
        case "language":
          return models_settings.KnowledgeArrayField.getKnowledgeLabelFromId(
            game.settings.get("atoria", "languages"),
            path_to_key[3],
          );
        case "monstrology":
          return models_settings.KnowledgeArrayField.getKnowledgeLabelFromId(
            game.settings.get("atoria", "monstrologies"),
            path_to_key[3],
          );
        case "zoology":
          return models_settings.KnowledgeArrayField.getKnowledgeLabelFromId(
            game.settings.get("atoria", "zoologies"),
            path_to_key[3],
          );
      }
    }
    let final_local_path = ["Ruleset", ...path_to_key, "Label"];
    return buildLocalizeString(...final_local_path);
  }

  static getKnowledgeInitialSuccess(actor_type, key) {
    switch (key) {
      case "magic":
      case "air":
      case "druidic":
      case "water":
      case "fire":
      case "occult":
      case "mental":
      case "holy":
      case "blood":
      case "earth":
      case "dazzling":
      case "breeze":
      case "lightning":
      case "kinetic":
      case "illusion":
      case "power":
      case "enchanted":
      case "astral":
      case "solicitude":
      case "changeforme":
      case "mutation":
      case "ablution":
      case "source":
      case "ice":
      case "torch":
      case "ignition":
      case "destruction":
      case "toxic":
      case "curse":
      case "ethereal":
      case "necromancy":
      case "blessing":
      case "piety":
      case "glory":
      case "purification":
      case "sacrifice":
      case "puncture":
      case "drain":
      case "bastion":
      case "telluric":
      case "metallic":
        return 0;

      default:
        if (actor_type == "non-player-character" && key == "martial") {
          return 0;
        }
        return 10;
    }
  }

  static getSkillOrKnowledgeTitle(actor, path) {
    if (actor?.type == "hero" && path == "system.skills.weapon") {
      return game.i18n.localize("ATORIA.Sheet.Hero.Combative");
    }

    let path_parts = path.split(".");
    path_parts.shift();

    let skill_label =
      actor?.system?.schema?.getField(path_parts)?.label ??
      this.getKnowledgeLabel(path_parts);

    return skill_label;
  }

  static getSkillOrKnowledgeCategoryTitle(actor, path) {
    let path_parts = path.split(".");
    path_parts.shift();
    path_parts.pop();
    let skill_cat_label = actor.system.schema.getField(path_parts)?.label;

    return skill_cat_label;
  }

  // Return the amount/value that must be restored for the time_phase (doesn't take in consideration the current amount/value)
  static getRestoredAttributes(actor, time_phase_type) {
    const restored_attributes = {};
    switch (time_phase_type) {
      case "combat":
        restored_attributes["stamina"] = actor.system.stamina.max;
        break;
      case "sleep": // also a rest
        restored_attributes["health"] = 4;
        restored_attributes["mana"] = actor.system.mana.max;
        restored_attributes["healing_inactive.amount"] = -1;
        restored_attributes["healing_inactive.medical"] = false;
        restored_attributes["healing_inactive.medical_2"] = false;
      case "rest":
        restored_attributes["mana"] =
          "mana" in restored_attributes
            ? restored_attributes["mana"]
            : 4 + actor.system.regain_rest_mana_mod;
        break;
      case "long-moon": // also a short-moon
        restored_attributes["sanity.regain_inactive"] = false;
        restored_attributes["healing_inactive.resurrection"] = false;
      case "short-moon":
        restored_attributes["endurance.regain_inactive"] = false;
        break;
    }
    return restored_attributes;
  }

  static _getEndurancePercentage(actor) {
    return Math.min(100, actor.system.endurance.value) / 100;
  }

  static getCurrentMaxMana(actor) {
    if (actor.type === "player-character") {
      return Math.max(
        1,
        Math.floor(actor.system.mana.max * this._getEndurancePercentage(actor)),
      );
    }
    return actor.system.mana.max;
  }

  static getCurrentMaxStamina(actor) {
    if (actor.type === "player-character")
      return Math.max(
        1,
        Math.floor(
          actor.system.stamina.max * this._getEndurancePercentage(actor),
        ),
      );
    return actor.system.stamina.max;
  }

  static getSkillCriticalSuccessAmount(skill_data) {
    if (!skill_data) return 0;
    const { success, critical_success_modifier } = skill_data;
    return Math.trunc(success / 10) + critical_success_modifier;
  }
  static getSkillCriticalFumbleAmount(skill_data) {
    if (!skill_data) return 0;
    const { critical_fumble_modifier } = skill_data;
    return 5 + critical_fumble_modifier;
  }

  static isBlindSkill(skill_path) {
    if (skill_path == undefined || skill_path == "") return false;
    const path_keys = skill_path.split(".");
    if (path_keys[0] !== "system") {
      console.warn("Invalid skill path");
      return false;
    }
    return path_keys[2] === "perceptions";
  }

  static getMainArmorValue(item) {
    if (!["armor"].includes(item.type)) return 0;
    if (!item.system.is_worn) return 0;
    if (item.system.position !== "torso") return 0;
    switch (item.system.armor_type) {
      case "without":
        return 0;
      case "light":
        return 1;
      case "medium":
        return 2;
      case "heavy":
        return 3;
    }
    return 0;
  }

  static getMaxHealingInactive(actor) {
    if (actor.type !== "player-character") return 0;
    return 4 - (100 - Math.min(actor.system.endurance.value, 100)) / 25;
  }

  static getWeaponSkills(_actor) {
    let weapon_skill_tree =
      RULESET.character.getSkillsTree("player-character").weapon;
    let weapon_skills = [];

    for (const martial_type in weapon_skill_tree) {
      for (const weapon_type of weapon_skill_tree[martial_type]) {
        weapon_skills.push(
          "system.skills.weapon." + martial_type + "." + weapon_type,
        );
      }
    }

    return weapon_skills;
  }

  static getAttackSaves() {
    return [
      "system.skills.physical.reflex.dodge",
      "system.skills.physical.reflex.parry",
    ];
  }

  static getOpposingSaves() {
    return [
      "system.skills.physical.reflex.dodge",
      "system.skills.physical.reflex.parry",
      "system.skills.physical.reflex.opportuneness",
      "system.skills.physical.sturdiness.tenacity",
      "system.skills.physical.sturdiness.force",
      "system.skills.physical.agility.balance",
      "system.skills.social.analyse.investigation",
      "system.skills.social.charisma.presence",
      "system.skills.social.spirit.will",
      "system.skills.social.spirit.guarding",
    ];
  }

  static getActiveKeywordsData(actor) {
    const keywords_active = {};
    for (const item of actor.items) {
      if (["weapon", "armor"].includes(item.type) && !item.system.is_worn) {
        continue;
      }
      const item_active_keywords = RULESET.item.getActiveKeywords(item);
      if (["weapon"].includes(item.type)) {
        if (
          item.system.associated_skill ==
          "system.skills.combative.weapon.shield"
        ) {
          for (let keyword of item_active_keywords) {
            if (["guard", "protection", "protect"].includes(keyword)) {
              keywords_active[keyword] = Math.min(
                (keywords_active[keyword] || 0) + item.system.keywords[keyword],
                RULESET.keywords.max_amount[keyword],
              );
            }
          }
        } else {
          if (item.system.is_secondary_weapon) {
            switch (item.system.associated_skill) {
              case "system.skills.combative.weapon.blade":
                keywords_active["guard"] = Math.min(
                  (keywords_active["guard"] || 0) + 1,
                  RULESET.keywords.max_amount.guard,
                );
                break;
              case "system.skills.combative.weapon.haft-slashing":
                keywords_active["brute"] = Math.min(
                  (keywords_active["brute"] || 0) + 1,
                  RULESET.keywords.max_amount.brute,
                );
                break;
              case "system.skills.combative.weapon.haft-bludgeonning-piercing":
                keywords_active["smash"] = Math.min(
                  (keywords_active["smash"] || 0) + 1,
                  RULESET.keywords.max_amount.smash,
                );
                break;
            }
          } else {
            for (let keyword of item_active_keywords) {
              if (!RULESET.keywords.weapon_linked.includes(keyword)) {
                keywords_active[keyword] = Math.min(
                  (keywords_active[keyword] || 0) +
                    item.system.keywords[keyword],
                  RULESET.keywords.max_amount[keyword],
                );
              }
            }
          }
        }
      } else {
        for (let keyword of item_active_keywords) {
          if (["direct"].includes(keyword)) {
            if (!Object.keys(keywords_active).includes("direct")) {
              keywords_active["direct"] = {};
            }
            keywords_active["direct"][item.system.keywords.direct_type] =
              Math.min(
                (keywords_active["direct"][item.system.keywords.direct_type] ||
                  0) + item.system.keywords.direct,
                RULESET.keywords.max_amount.direct,
              );
          } else if (["preserve", "reserve"].includes(keyword)) {
            if (!Object.keys(keywords_active).includes(keyword)) {
              keywords_active[keyword] = [];
            }
            keywords_active[keyword].push(item.uuid);
          } else {
            keywords_active[keyword] = Math.min(
              (keywords_active[keyword] || 0) + item.system.keywords[keyword],
              RULESET.keywords.max_amount[keyword],
            );
          }
        }
      }
    }

    return keywords_active;
  }

  static getSkillAssociatedKeywordsEffects(actor, item, skill_path) {
    if (skill_path === "") {
      return [];
    }
    const skill_associated_keywords_data = [];

    const actor_active_sharable_keywords_data =
      this.getActiveSharableKeywordsLevel(actor);
    const item_active_keywords_data =
      RULESET.item.getWeaponNonSharableActiveKeywords(item);
    const active_keywords = Object.assign(
      actor_active_sharable_keywords_data,
      item_active_keywords_data,
    );

    let skill_path_is_martial_knowledge = [
      RULESET.character.MARTIAL_CONTACT_PATH,
      RULESET.character.MARTIAL_APART_PATH,
    ].includes(skill_path);

    for (const keyword_id in active_keywords) {
      if (keyword_id == "direct") {
        if (
          skill_path_is_martial_knowledge &&
          item !== undefined &&
          item.type == "weapon" &&
          item.system.keywords.direct > 0 &&
          active_keywords["direct"][item.system.keywords.direct_type]
        ) {
          let keyword_effect = RULESET.character.getKeywordEffect(
            actor,
            keyword_id,
            active_keywords[keyword_id][item.system.keywords.direct_type],
          );
          keyword_effect.direct_type = item.system.keywords.direct_type;
          skill_associated_keywords_data.push(keyword_effect);
        }
      } else {
        let keyword_effect = RULESET.character.getKeywordEffect(
          actor,
          keyword_id,
          active_keywords[keyword_id],
        );
        if (
          (keyword_effect.is_shown_on_attack &&
            item !== undefined &&
            item.type == "weapon") ||
          keyword_effect.skill_alterations.some((skill_alt) =>
            skill_alt.associated_skill.startsWith(skill_path),
          )
        ) {
          skill_associated_keywords_data.push(keyword_effect);
        }
      }
    }

    return skill_associated_keywords_data;
  }

  static get_encumbrance_level(actor) {
    if (actor.system.encumbrance.value > actor.system.encumbrance.max) {
      return "over";
    } else if (
      actor.system.encumbrance.value >=
      actor.system.encumbrance.max - 4
    ) {
      return "limit";
    }
    return "";
  }

  static getActiveSharableKeywordsLevel(actor) {
    const keywords_active = {};
    for (const item of actor.items) {
      if (["weapon", "armor"].includes(item.type) && !item.system.is_worn) {
        continue;
      }
      if (
        item.system.is_secondary_weapon != undefined &&
        item.system.is_secondary_weapon
      ) {
        if (item.system.secondary_weapon_keyword != "") {
          keywords_active[item.system.secondary_weapon_keyword] =
            (keywords_active[item.system.secondary_weapon_keyword] || 0) + 1;
        }
        continue;
      }

      const item_active_keywords = RULESET.item.getActiveKeywords(item);

      for (let keyword of item_active_keywords) {
        if (keyword == "direct") {
          if (item.type == "weapon") {
            continue; // On weapon direct is meant to inform on what type they are
          }
          if (keywords_active["direct"] == undefined) {
            keywords_active["direct"] = {};
          }
          keywords_active["direct"][item.system.keywords["direct_type"]] =
            (keywords_active["direct"][item.system.keywords["direct_type"]] ||
              0) + item.system.keywords[keyword];
        } else if (RULESET.keywords.sharable_keywords.includes(keyword)) {
          keywords_active[keyword] =
            (keywords_active[keyword] || 0) + item.system.keywords[keyword];
        }
      }
    }

    return keywords_active;
  }

  static getKeywordEffect(actor, keyword_id, asked_level = undefined) {
    if (keyword_id == "preserve") {
      asked_level = 1;
    }

    let wanted_level =
      asked_level != undefined
        ? asked_level
        : (actor.system.active_sharable_keywords_level[keyword_id] ?? 0);
    if (wanted_level <= 0) {
      return undefined;
    }
    let keyword_field = actor.system.keywords[keyword_id];
    if (keyword_field == undefined) return undefined;
    let effect = null;
    switch (wanted_level) {
      case 1:
        effect = keyword_field.effect_level_1;
        break;
      case 2:
        effect = keyword_field.effect_level_2;
        break;
      case 3:
        effect = keyword_field.effect_level_3;
        break;
      case 4:
        effect = keyword_field.effect_level_4;
        break;
      case 5:
        effect = keyword_field.effect_level_5;
        break;
    }
    if (effect == null) {
      return this.getKeywordEffect(actor, keyword_id, wanted_level - 1);
    }
    effect["label"] = game.i18n.localize(
      actor.system.schema.getField("keywords").getField(keyword_id).label,
    );
    effect["id"] = keyword_id;
    return effect;
  }

  static get_usable_initiative(actor) {
    if (["chest"].includes(actor.type)) return "";
    let initiative = actor.system.initiative;

    let obstruct_effect = this.getKeywordEffect(actor, "obstruct");
    console.debug("obstruct_effect");
    console.debug(obstruct_effect);
    if (obstruct_effect == undefined) return initiative;

    let effects = roll_helpers.extract_effect_from_string(
      obstruct_effect.effect,
    );

    if (effects.length > 0) {
      let initative_effect = effects.find(
        (eff) => eff.flavor == game.i18n.localize("ATORIA.Ruleset.Initiative"),
      );

      if (initative_effect != undefined) {
        initiative +=
          initative_effect.formula +
          "[" +
          game.i18n.localize("ATORIA.Ruleset.Keywords.Obstruct") +
          "]";
      }
    }

    return initiative;
  }

  static async applyTimePhases(actor, time_phases_type_to_apply) {
    let changelog_messages = [];
    let update = {};
    for (const i of actor.items) {
      for (const time_phase of time_phases_type_to_apply) {
        let item_changelog = await i.applyTimePhase(time_phase);
        changelog_messages.push(...item_changelog);
      }
    }
    if (time_phases_type_to_apply.includes("combat")) {
      {
        let previous = actor.system.stamina.value;
        let new_value = RULESET.character.getCurrentMaxStamina(actor);
        if (previous != new_value) {
          update["system.stamina.value"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("stamina").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
      // mot clefs
      const active_keywords =
        RULESET.character.getActiveSharableKeywordsLevel(actor);
      for (const [keyword_id, level] of Object.entries(active_keywords)) {
        if (keyword_id == "direct") {
          for (const [direct_type, direct_level] of Object.entries(level)) {
            let effect = RULESET.character.getKeywordEffect(
              actor,
              keyword_id,
              direct_level,
            );
            let previous =
              actor.system.keywords[keyword_id].limit_remaining[direct_type];
            let new_value = effect.limit_amount;

            if (previous != new_value) {
              update[
                `system.keywords.${keyword_id}.limit_remaining.${direct_type}`
              ] = new_value;
              changelog_messages.push(
                game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
                  type:
                    game.i18n.localize(
                      actor.system.schema.getField(`keywords.${keyword_id}`)
                        .label,
                    ) +
                    "+".repeat(level - 1) +
                    " " +
                    direct_type,
                  previous: previous,
                  new: new_value,
                }),
              );
            }
          }
        } else {
          let effect = RULESET.character.getKeywordEffect(
            actor,
            keyword_id,
            level,
          );
          let previous = actor.system.keywords[keyword_id].limit_remaining;
          let new_value = effect.limit_amount;

          if (previous != new_value) {
            update[`system.keywords.${keyword_id}.limit_remaining`] = new_value;
            changelog_messages.push(
              game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
                type:
                  game.i18n.localize(
                    actor.system.schema.getField(`keywords.${keyword_id}`)
                      .label,
                  ) + "+".repeat(level - 1),
                previous: previous,
                new: new_value,
              }),
            );
          }
        }
      }
    }
    if (time_phases_type_to_apply.includes("rest")) {
      if (!time_phases_type_to_apply.includes("sleep")) {
        let previous = actor.system.mana.value;
        let new_value = Math.min(
          previous + 4 + actor.system.regain_rest_mana_mod,
          RULESET.character.getCurrentMaxMana(actor),
        );
        if (previous != new_value) {
          update["system.mana.value"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("mana").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
    }
    if (time_phases_type_to_apply.includes("sleep")) {
      {
        let previous = actor.system.health.value;
        let new_value = Math.min(previous + 4, actor.system.health.max);
        if (previous != new_value) {
          update["system.health.value"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("health").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
      {
        let previous = actor.system.healing_inactive.medical ? 1 : 0;
        if (previous > 0) {
          update["system.healing_inactive.medical"] = false;
          if (actor.system.healing_inactive.medical_2) {
            previous = 2;
            update["system.healing_inactive.medical_2"] = false;
          }
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("healing_inactive.medical").label,
              ),
              previous: previous,
              new: 0,
            }),
          );
        }
      }
      {
        let previous = actor.system.healing_inactive.amount;
        let new_value = Math.max(previous - 1, 0);
        if (previous != new_value) {
          update["system.healing_inactive.amount"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("healing_inactive.amount").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
      {
        let previous = actor.system.mana.value;
        let new_value = RULESET.character.getCurrentMaxMana(actor);
        if (previous != new_value) {
          update["system.mana.value"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("mana").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
    }
    if (time_phases_type_to_apply.includes("short-moon")) {
      if (actor.type == "player-character") {
        let previous = actor.system.endurance.regain_inactive;
        let new_value = false;
        if (previous != new_value) {
          update["system.endurance.regain_inactive"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("endurance.regain_inactive").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
    }
    if (time_phases_type_to_apply.includes("long-moon")) {
      if (actor.type == "player-character") {
        let previous = actor.system.sanity.regain_inactive;
        let new_value = false;
        if (previous != new_value) {
          update["system.sanity.regain_inactive"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("sanity.regain_inactive").label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
      {
        let previous = actor.system.healing_inactive.resurrection;
        let new_value = false;
        if (previous != new_value) {
          update["system.healing_inactive.resurrection"] = new_value;
          changelog_messages.push(
            game.i18n.format("ATORIA.Chat_message.Changelog.Regain", {
              type: game.i18n.localize(
                actor.system.schema.getField("healing_inactive.resurrection")
                  .label,
              ),
              previous: previous,
              new: new_value,
            }),
          );
        }
      }
    }
    actor.update(update);
    return changelog_messages;
  }
};

RULESET["item"] = class ItemRuleset {
  static getActableModifiersApplicable(item) {
    if (item.actor === undefined || item.actor === null) return [];
    const available_actable_modifiers = [];
    for (let i of item.actor.getActableModifierList()) {
      if (this.isActableModifierApplicable(item, i))
        available_actable_modifiers.push(i);
    }
    return available_actable_modifiers;
  }

  static getActableModifiersAvailable(item, skill_path) {
    if (!["spell", "action", "weapon"].includes(item.type)) return [];

    switch (item.type) {
      case "action":
      case "spell":
        return item.system.usable_actable_modifiers.map((id) => {
          return item.actor.items.get(id);
        });
      case "weapon": {
        let skill_paths = skill_path.includes("///")
          ? skill_path.split("///")
          : [skill_path];

        let usable_actable_modifiers = [];
        switch (skill_paths[0]) {
          case RULESET.character.MARTIAL_CONTACT_PATH:
            usable_actable_modifiers.push(
              ...item.system.usable_actable_modifiers_typed.filter(
                (act_mod_id_data) => act_mod_id_data.contact,
              ),
            );
            break;
          case RULESET.character.MARTIAL_APART_PATH:
            usable_actable_modifiers.push(
              ...item.system.usable_actable_modifiers_typed.filter(
                (act_mod_id_data) => act_mod_id_data.apart,
              ),
            );
            break;
        }
        return usable_actable_modifiers.map((act_mod_id_data) => {
          return item.actor.items.get(act_mod_id_data.uuid);
        });
      }
    }

    return [];
  }

  static getActableModifiersTypedApplicable(item) {
    if (item.type !== "weapon") {
      console.error("Invalid call, only weapon have typed modifier data");
      return [];
    }
    let actable_mod_list = this.getActableModifiersApplicable(item);

    return actable_mod_list.map((actable_mod) => {
      let found_item = foundry.utils.deepClone(
        item.system.usable_actable_modifiers_typed.find(
          (data) => data.uuid === actable_mod._id,
        ),
      );
      if (found_item === undefined) {
        found_item = {
          actable: actable_mod,
          main: false,
          throw: false,
          focuser: false,
        };
      } else {
        found_item.actable = actable_mod;
      }
      return found_item;
    });
  }

  static isActableModifierApplicable(item, actable_modifier) {
    if (!["technique", "incantatory-addition"].includes(actable_modifier.type))
      return false;
    switch (item.type) {
      case "spell":
        if (actable_modifier.type === "incantatory-addition") return true;
        break;
      case "action":
        if (actable_modifier.type === "incantatory-addition")
          return item.system.is_magic;
        if (actable_modifier.type === "technique") return !item.system.is_magic;
        break;
      case "weapon":
        if (actable_modifier.type === "technique") return true;
        break;
    }
    return false;
  }

  static getActiveKeywords(item) {
    if (item === null || item === undefined) return [];
    if (!["kit", "weapon", "armor"].includes(item.type)) return [];
    const keywords_active = new Set();
    const ignored_key = [
      "reserve_max",
      "reserve_current",
      "sly_amount",
      "direct_type",
      "preserve",
      "preserve_mana",
      "preserve_health",
      "preserve_stamina",
      "preserve_endurance",
      "preserve_sanity",
    ];
    for (const keyword of Object.keys(item.system.keywords)) {
      if (ignored_key.includes(keyword)) {
        switch (keyword) {
          case "preserve":
            if (item.system.keywords.preserve.active) {
              keywords_active.add(keyword);
            }
            break;
          default:
            continue;
        }
      } else {
        if (keyword == "direct" && item.type == "weapon") {
          continue; // direct is a marker and not a keywords on weapons
        }
        if (Number(item.system.keywords[keyword]) > 0) {
          keywords_active.add(keyword);
        }
      }
    }
    return keywords_active;
  }

  static getWeaponLinkedActiveKeywords(item) {
    let active_keywords = this.getActiveKeywords(item);
    return active_keywords.filter((key) =>
      RULESET.keywords.weapon_linked.includes(key),
    );
  }

  static getWeaponNonSharableActiveKeywords(item) {
    if (item == undefined) return {};
    const active_keywords = this.getActiveKeywords(item).filter(
      (key) => !RULESET.keywords.sharable_keywords.includes(key),
    );
    const active_keyswords_data = {};
    for (const keyword_id of active_keywords) {
      active_keyswords_data[keyword_id] = item.system.keywords[keyword_id];
    }
    return active_keyswords_data;
  }

  static attackFromWeapon(item) {
    const new_item = foundry.utils.deepClone(item);
    new_item.system.cost_list = [];
    if (new_item.system.associated_skill || item.system.is_focuser) {
      new_item.system.cost_list.push(RULESET.general.getCostWeaponAttack(item));
    }
    return new_item;
  }

  static getSavesAsked(item) {
    return item.system.saves_asked ?? [];
  }

  static applyRollDataRules(item, roll_data) {
    if (
      item.type == "weapon" &&
      roll_data.path == RULESET.character.THROW_SKILL_PATH
    ) {
      roll_data.dos_mod -= 2;
    }
  }

  static isCompatibleItemFromMartialRoll(item, martial_type) {
    if (item.type != "weapon") return false;
    switch (martial_type) {
      case "contact":
        return item.system.associated_skill.startsWith(
          RULESET.character.MARTIAL_CONTACT_WEAPON_PATH,
        );

      case "apart":
        return true;

      default:
        return false;
    }
  }

  static getApplicableWeaponSkillFromKnowledge(
    actor,
    weapon_data,
    martial_knowledge_type,
  ) {
    let skills = [];

    switch (martial_knowledge_type) {
      case "contact":
        if (
          weapon_data.system.associated_skill.startsWith(
            RULESET.character.MARTIAL_CONTACT_WEAPON_PATH,
          )
        ) {
          skills.push(
            actor.getSkillFromPath(weapon_data.system.associated_skill),
          );
        }
        break;
      case "apart":
        if (
          weapon_data.system.is_focuser &&
          weapon_data.system.associated_skill !=
            RULESET.character.WAND_SKILL_PATH
        ) {
          let enchant_skill = actor.getSkillFromPath(
            RULESET.character.ENCHANTED_SKILL_PATH,
          );

          if (
            enchant_skill !== undefined &&
            actor.type == "non-player-character"
          ) {
            enchant_skill.label = game.i18n.localize(
              "ATORIA.Ruleset.Skills.Weapon.Apart.Enchanted.Label",
            );
          }
          skills.push(enchant_skill);
        }
        {
          let asso_skill = foundry.utils.deepClone(
            actor.getSkillFromPath(weapon_data.system.associated_skill),
          );
          if (
            asso_skill !== undefined &&
            !weapon_data.system.associated_skill.startsWith(
              RULESET.character.MARTIAL_APART_WEAPON_PATH,
            )
          ) {
            asso_skill.label = game.i18n.localize(
              "ATORIA.Ruleset.Attack.Throw",
            );
          }
          skills.push(asso_skill);
        }
        break;
    }
    return skills.filter((skill) => skill != undefined);
  }

  static getFinalSkillDataFromKnowledgeAndWeapon(
    knowledge_skill,
    weapon_skill,
  ) {
    let skill_data = {
      success: knowledge_skill.success + weapon_skill.success,
      mastery: knowledge_skill.mastery + weapon_skill.mastery,
      critical_success_modifier:
        knowledge_skill.critical_success_modifier +
        weapon_skill.critical_success_modifier,
      critical_fumble_modifier:
        knowledge_skill.critical_fumble_modifier +
        weapon_skill.critical_fumble_modifier,
    };

    let related_status_effects = [];
    if (knowledge_skill.related_status_effects.length > 0)
      related_status_effects.push(...knowledge_skill.related_status_effects);
    if (weapon_skill.related_status_effects.length > 0)
      related_status_effects.push(...weapon_skill.related_status_effects);

    skill_data.related_status_effects = Array.from(
      new Map(
        related_status_effects.map((status) => [status.id, status]),
      ).values(),
    );

    skill_data.usable_keywords = [];
    if (knowledge_skill.usable_keywords.length > 0)
      skill_data.usable_keywords.push(...knowledge_skill.usable_keywords);
    if (weapon_skill.usable_keywords.length > 0)
      skill_data.usable_keywords.push(...weapon_skill.usable_keywords);

    skill_data.usable_perks = [];
    if (knowledge_skill.usable_perks.length > 0)
      skill_data.usable_perks.push(...knowledge_skill.usable_perks);
    if (weapon_skill.usable_perks.length > 0)
      skill_data.usable_perks.push(...weapon_skill.usable_perks);

    return {
      success: skill_data.success,
      critical_success_amount:
        RULESET.character.getSkillCriticalSuccessAmount(skill_data),
      critical_fumble_amount:
        RULESET.character.getSkillCriticalFumbleAmount(skill_data),
      label: weapon_skill.label,
      path: knowledge_skill.path + "///" + weapon_skill.path,
      wanted_path:
        knowledge_skill.wanted_path + "///" + weapon_skill.wanted_path,
      proper_label: weapon_skill.proper_label,

      mastery: skill_data.mastery,

      related_status_effects: skill_data.related_status_effects,
      usable_keywords: skill_data.usable_keywords,
      usable_perks: skill_data.usable_perks,

      type: "skill",
    };
  }
};

RULESET["time_phases"] = {
  permanent: "ATORIA.Ruleset.Time_phase.Permanent",
  combat: "ATORIA.Ruleset.Time_phase.Combat",
  rest: "ATORIA.Ruleset.Time_phase.Rest",
  sleep: "ATORIA.Ruleset.Time_phase.Sleep",
  "short-moon": "ATORIA.Ruleset.Time_phase.Short_moon",
  "long-moon": "ATORIA.Ruleset.Time_phase.Long_moon",
};

RULESET["time_units"] = {
  second: "ATORIA.Ruleset.Time_unit.Seconds",
  turn: "ATORIA.Ruleset.Time_unit.Turns",
  round: "ATORIA.Ruleset.Time_unit.Rounds",
  minute: "ATORIA.Ruleset.Time_unit.Minutes",
  hour: "ATORIA.Ruleset.Time_unit.Hours",
};

RULESET["skill_alterations"] = {
  hand_handled: "ATORIA.Model.Skill_alteration.Hand_handled",
  one_degree_of_success_gain:
    "ATORIA.Model.Skill_alteration.One_degree_of_success_gain",
  one_degree_of_success_loss:
    "ATORIA.Model.Skill_alteration.One_degree_of_success_loss",
  two_degree_of_success_gain:
    "ATORIA.Model.Skill_alteration.Two_degree_of_success_gain",
  two_degree_of_success_loss:
    "ATORIA.Model.Skill_alteration.Two_degree_of_success_loss",
  advantage: "ATORIA.Model.Skill_alteration.Advantage",
  disadvantage: "ATORIA.Model.Skill_alteration.Disadvantage",
  advantage_n_one_degree_of_success_gain:
    "ATORIA.Model.Skill_alteration.Advantage_n_One_degree_of_success_gain",
  disadvantage_n_one_degree_of_success_loss:
    "ATORIA.Model.Skill_alteration.Disadvantage_n_One_degree_of_success_loss",
};

RULESET["aiming"] = {
  type: {
    none: "ATORIA.Ruleset.Aiming.None.Label",
    joint: "ATORIA.Ruleset.Aiming.Joint.Label",

    arm: "ATORIA.Ruleset.Aiming.Arm.Label",
    hand: "ATORIA.Ruleset.Aiming.Hand.Label",

    leg: "ATORIA.Ruleset.Aiming.Leg.Label",
    foot: "ATORIA.Ruleset.Aiming.Foot.Label",

    head: "ATORIA.Ruleset.Aiming.Head.Label",
  },
  description: {
    none: "ATORIA.Ruleset.Aiming.None.Description",
    joint: "ATORIA.Ruleset.Aiming.Joint.Description",

    arm: "ATORIA.Ruleset.Aiming.Arm.Description",
    hand: "ATORIA.Ruleset.Aiming.Hand.Description",

    leg: "ATORIA.Ruleset.Aiming.Leg.Description",
    foot: "ATORIA.Ruleset.Aiming.Foot.Description",

    head: "ATORIA.Ruleset.Aiming.Head.Description",
  },
  applyToRoll: function (roll_setup, aiming_type) {
    switch (aiming_type) {
      case "joint":
        roll_setup.dos_mod -= 2;
        break;

      case "arm":
        roll_setup.dos_mod -= 1;
        break;
      case "hand":
        roll_setup.dos_mod -= 2;
        break;

      case "leg":
        roll_setup.dos_mod -= 1;
        break;
      case "foot":
        roll_setup.dos_mod -= 2;
        break;

      case "head":
        roll_setup.dos_mod -= 3;
        break;
    }
  },
  saves_asked: {
    none: [],
    joint: [],

    arm: ["system.skills.physical.sturdiness.tenacity"],
    hand: [],

    leg: ["system.skills.physical.sturdiness.tenacity"],
    foot: [],

    head: ["system.skills.physical.sturdiness.tenacity"],
  },
  get_descriptive_html: function (aiming_type) {
    if (aiming_type === "none") {
      return "";
    }
    return `
    <label data-tooltip="${game.i18n.localize(this.description[aiming_type])}">${game.i18n.localize("ATORIA.Dialog.Roll.Aiming")}: ${game.i18n.localize(this.type[aiming_type])}</label>
    `;
  },
};

RULESET["keywords"] = {
  with_type: {
    preserve: {
      mana: "ATORIA.Ruleset.Mana",
      health: "ATORIA.Ruleset.Health",
      stamina: "ATORIA.Ruleset.Stamina",
      sanity: "ATORIA.Ruleset.Sanity",
      endurance: "ATORIA.Ruleset.Endurance",
      all: "ATORIA.Ruleset.All",
    },
  },
  max_amount: {
    two_handed: 5,
    sharpened: 1,
    reach: 5,
    brute: 5,
    deployable: 5,
    smash: 5,
    guard: 5,
    throwable: 5,
    light: 5,
    heavy: 5,
    penetrating: 5,
    versatile: 5,
    quick: 5,
    recharge: 5,
    somatic: 5,
    reserve: 5,
    sly: 5,

    noisy: 4,
    obstruct: 4,
    restrictive: 4,

    gruff: 4,
    tough: 4,
    grip: 4,
    resistant: 4,
    sturdy: 4,
    stable: 4,

    direct: 4,
    preserve: 1,
  },
  weapon_linked: [
    "two_handed",
    "sharpened",
    "deployable",
    "smash",
    "throwable",
    "heavy",
    "versatile",
    "quick",
    "recharge",
    "somatic",
    "reserve",
    "sly",
    "preserve",
  ],

  get_description: function (keyword_id, amount) {
    let pluses = "";
    for (let i = 1; i < amount; i++) {
      pluses += "+";
    }
    return game.i18n.localize(
      buildLocalizeString("Ruleset", "Keywords_description", keyword_id) +
        pluses,
    );
  },

  get_localized_name: function (keyword_id, amount) {
    let pluses = "";
    for (let i = 1; i < amount; i++) {
      pluses += "+";
    }
    return (
      game.i18n.localize(
        buildLocalizeString("Ruleset", "Keywords", keyword_id),
      ) + pluses
    );
  },

  sharable_keywords: [
    "reach",
    "brute",
    "guard",
    "smash",
    "noisy",
    "obstruct",
    "restrictive",
    "gruff",
    "tough",
    "grip",
    "resistant",
    "sturdy",
    "stable",
    "direct",
  ],

  // "Equip": "Équipé",
  // "Protect": "Protégé",
  // "Protection": "Protection",
  // "Fluxian": "Fluctuant"
  getKeywordsList: function () {
    return [
      {
        id: "deployable",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Deployable",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Deployable",
      },
      {
        id: "light",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Light",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Light",
      },
      {
        id: "heavy",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Heavy",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Heavy+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Heavy+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Heavy+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Heavy+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Heavy",
      },
      {
        id: "reserve",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reserve",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reserve",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Reserve",
      },
      {
        id: "quick",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Quick",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Quick+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Quick++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Quick++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Quick++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Quick",
      },
      {
        id: "recharge",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Recharge",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Recharge",
      },
      {
        id: "somatic",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Somatic",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Somatic",
      },
      {
        id: "two_handed",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Two_handed",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Two_handed+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Two_handed+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Two_handed+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Two_handed+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Two_handed",
      },
      {
        id: "sharpened",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sharpened",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Sharpened",
      },
      {
        id: "reach",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reach",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reach+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.OPPORTUNITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reach++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.OPPORTUNITY_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 1,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reach++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.OPPORTUNITY_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 1,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Reach++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.OPPORTUNITY_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 1,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Reach",
      },
      {
        id: "brute",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Brute",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Brute+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Brute++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Brute+++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Brute++++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Brute",
      },
      {
        id: "smash",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Smash",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Smash+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Smash++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Smash++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Smash++",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Smash",
      },
      {
        id: "guard",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Guard",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.PARRY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Guard+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.PARRY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Guard++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.PARRY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Guard+++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.PARRY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Guard++++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.PARRY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Guard",
      },
      {
        id: "penetrating",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Penetrating",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Penetrating+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Penetrating+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Penetrating+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Penetrating+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Penetrating",
      },
      {
        id: "versatile",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Versatile",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Versatile",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Versatile",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Versatile",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Versatile",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_CONTACT_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Versatile",
      },
      {
        id: "throwable",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Throwable",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Throwable+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 2,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Throwable+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 2,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Throwable+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 2,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Throwable+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.MARTIAL_APART_PATH,
                dos_mod: 2,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Throwable",
      },
      {
        id: "sly",
        is_shown_on_attack: true,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sly",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sly",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Sly",
      },
      {
        id: "direct",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Direct",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Direct",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Direct",
      },
      // ------
      {
        id: "gruff",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Gruff",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.FORCE_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Gruff+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.FORCE_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Gruff++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.FORCE_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Gruff+++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.FORCE_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 2,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Gruff",
      },
      {
        id: "tough",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Tough",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Tough+",
            ),
            skill_alterations: [],
            limit_amount: 2,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Tough++",
            ),
            skill_alterations: [],
            limit_amount: 3,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Tough+++",
            ),
            skill_alterations: [],
            limit_amount: 5,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Tough++++",
            ),
            skill_alterations: [],
            limit_amount: 7,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Tough",
      },
      {
        id: "grip",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Grip",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Grip+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 1,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Grip",
      },
      {
        id: "resistant",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Resistant",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Resistant+",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Resistant++",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Resistant+++",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Resistant++++",
            ),
            skill_alterations: [],
            limit_amount: 2,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Resistant",
      },
      {
        id: "sturdy",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sturdy",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sturdy+",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sturdy++",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sturdy+++",
            ),
            skill_alterations: [],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Sturdy++++",
            ),
            skill_alterations: [],
            limit_amount: 2,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Sturdy",
      },
      {
        id: "stable",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Stable",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Stable+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Stable++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 1,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Stable+++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.TENACITY_SKILL_PATH,
                dos_mod: 1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 2,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Stable",
      },
      // ---
      {
        id: "noisy",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Noisy",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SILENCE_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.STEALTH_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Noisy+",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SILENCE_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 1,
              },
              {
                associated_skill: RULESET.character.STEALTH_SKILL_PATH,
                dos_mod: 0,
                adv_amount: 0,
                disadv_amount: 1,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Noisy++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SILENCE_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
              {
                associated_skill: RULESET.character.STEALTH_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Noisy++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SILENCE_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
              {
                associated_skill: RULESET.character.STEALTH_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
            ],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Noisy++",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SILENCE_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
              {
                associated_skill: RULESET.character.STEALTH_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 1,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Noisy",
      },
      {
        id: "obstruct",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Obstruct",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Obstruct+",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Obstruct",
      },
      {
        id: "restrictive",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Restrictive",
            ),
            skill_alterations: [
              {
                associated_skill: RULESET.character.SIGHT_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill:
                  RULESET.character.EARTING_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.SMELL_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill: RULESET.character.TASTE_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill:
                  RULESET.character.INSTINCT_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
              {
                associated_skill:
                  RULESET.character.MAGICE_PERCEPTION_SKILL_PATH,
                dos_mod: -1,
                adv_amount: 0,
                disadv_amount: 0,
              },
            ],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Restrictive",
      },
      {
        id: "preserve",
        is_shown_on_attack: false,
        initial_levels: [
          {
            effect: game.i18n.localize(
              "ATORIA.Ruleset.Keywords_description.Preserve",
            ),
            skill_alterations: [],
            limit_amount: 0,
          },
        ],
        label: "ATORIA.Ruleset.Keywords.Preserve.Label",
      },
    ];
  },
};

RULESET["armor"] = {
  positions: {
    head: "ATORIA.Ruleset.Armor.Position.Head",
    neck: "ATORIA.Ruleset.Armor.Position.Neck",
    torso: "ATORIA.Ruleset.Armor.Position.Torso",
    shoulders: "ATORIA.Ruleset.Armor.Position.Shoulders",
    arms: "ATORIA.Ruleset.Armor.Position.Arms",
    hands: "ATORIA.Ruleset.Armor.Position.Hands",
    waist: "ATORIA.Ruleset.Armor.Position.Waist",
    legs: "ATORIA.Ruleset.Armor.Position.Legs",
    feet: "ATORIA.Ruleset.Armor.Position.Feet",
    rings: "ATORIA.Ruleset.Armor.Position.Rings",
  },
  types: {
    without: "ATORIA.Ruleset.Armor.Type.Without",
    light: "ATORIA.Ruleset.Armor.Type.Light",
    medium: "ATORIA.Ruleset.Armor.Type.Medium",
    heavy: "ATORIA.Ruleset.Armor.Type.Heavy",
  },
};

RULESET["actable"] = {
  somatic_types: {
    none: "ATORIA.Ruleset.Somatic.None",
    gesture: "ATORIA.Ruleset.Somatic.Gesture",
    one_hand: "ATORIA.Ruleset.Somatic.One_hand",
    two_hands: "ATORIA.Ruleset.Somatic.Two_hands",
    meditate: "ATORIA.Ruleset.Somatic.Meditate",
  },
  associated_magic_schools: {
    "system.knowledges.magic.air.dazzling": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "air",
      "dazzling",
      "full_label",
    ),
    "system.knowledges.magic.air.breeze": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "air",
      "breeze",
      "full_label",
    ),
    "system.knowledges.magic.air.lightning": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "air",
      "lightning",
      "full_label",
    ),
    "system.knowledges.magic.mental.kinetic": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "mental",
      "kinetic",
      "full_label",
    ),
    "system.knowledges.magic.mental.illusion": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "mental",
      "illusion",
      "full_label",
    ),
    "system.knowledges.magic.mental.power": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "mental",
      "power",
      "full_label",
    ),
    "system.knowledges.magic.mental.enchanted": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "mental",
      "enchanted",
      "full_label",
    ),
    "system.knowledges.magic.druidic.astral": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "druidic",
      "astral",
      "full_label",
    ),
    "system.knowledges.magic.druidic.solicitude": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "druidic",
      "solicitude",
      "full_label",
    ),
    "system.knowledges.magic.druidic.changeforme": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "druidic",
      "changeforme",
      "full_label",
    ),
    "system.knowledges.magic.druidic.mutation": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "druidic",
      "mutation",
      "full_label",
    ),
    "system.knowledges.magic.water.ablution": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "water",
      "ablution",
      "full_label",
    ),
    "system.knowledges.magic.water.source": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "water",
      "source",
      "full_label",
    ),
    "system.knowledges.magic.water.ice": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "water",
      "ice",
      "full_label",
    ),
    "system.knowledges.magic.fire.torch": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "fire",
      "torch",
      "full_label",
    ),
    "system.knowledges.magic.fire.ignition": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "fire",
      "ignition",
      "full_label",
    ),
    "system.knowledges.magic.fire.destruction": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "fire",
      "destruction",
      "full_label",
    ),
    "system.knowledges.magic.occult.toxic": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "occult",
      "toxic",
      "full_label",
    ),
    "system.knowledges.magic.occult.curse": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "occult",
      "curse",
      "full_label",
    ),
    "system.knowledges.magic.occult.ethereal": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "occult",
      "ethereal",
      "full_label",
    ),
    "system.knowledges.magic.occult.necromancy": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "occult",
      "necromancy",
      "full_label",
    ),
    "system.knowledges.magic.holy.blessing": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "holy",
      "blessing",
      "full_label",
    ),
    "system.knowledges.magic.holy.piety": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "holy",
      "piety",
      "full_label",
    ),
    "system.knowledges.magic.holy.glory": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "holy",
      "glory",
      "full_label",
    ),
    "system.knowledges.magic.holy.purification": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "holy",
      "purification",
      "full_label",
    ),
    "system.knowledges.magic.blood.sacrifice": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "blood",
      "sacrifice",
      "full_label",
    ),
    "system.knowledges.magic.blood.puncture": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "blood",
      "puncture",
      "full_label",
    ),
    "system.knowledges.magic.blood.drain": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "blood",
      "drain",
      "full_label",
    ),
    "system.knowledges.magic.earth.bastion": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "earth",
      "bastion",
      "full_label",
    ),
    "system.knowledges.magic.earth.telluric": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "earth",
      "telluric",
      "full_label",
    ),
    "system.knowledges.magic.earth.metallic": buildLocalizeString(
      "ruleset",
      "knowledges",
      "magic",
      "earth",
      "metallic",
      "full_label",
    ),
  },
};

RULESET["status_effects"] = [
  {
    id: "hungry",
    name: "ATORIA.Ruleset.Status_effect.Hungry.Label",
    img: "systems/atoria/imgs/meat.svg",
    description: "ATORIA.Ruleset.Status_effect.Hungry.Description",
  },
  {
    id: "banished",
    name: "ATORIA.Ruleset.Status_effect.Banished.Label",
    img: "systems/atoria/imgs/portal.svg",
    description: "ATORIA.Ruleset.Status_effect.Banished.Description",
  },
  {
    id: "shattered",
    name: "ATORIA.Ruleset.Status_effect.Shattered.Label",
    img: "systems/atoria/imgs/cracked-shield.svg",
    description: "ATORIA.Ruleset.Status_effect.Shattered.Description",
    changes: [
      {
        key: "system.armor.main",
        phase: "initial",
        priority: 0,
        type: "subtract",
        value: 1,
      },
    ],
  },
  {
    id: "brutal",
    name: "ATORIA.Ruleset.Status_effect.Brutal.Label",
    img: "systems/atoria/imgs/chopped-skull.svg",
    description: "ATORIA.Ruleset.Status_effect.Brutal.Description",
  },
  {
    id: "channelling",
    name: "ATORIA.Ruleset.Status_effect.Channelling.Label",
    img: "systems/atoria/imgs/brainstorm.svg",
    description: "ATORIA.Ruleset.Status_effect.Channelling.Description",
  },
  {
    id: "blindness",
    name: "ATORIA.Ruleset.Status_effect.Blindness.Label",
    img: "icons/svg/blind.svg",
    description: "ATORIA.Ruleset.Status_effect.Blindness.Description",
    changes: [
      {
        key: "token.detectionModes.basicSight.enabled",
        phase: "initial",
        priority: 0,
        type: "override",
        value: false,
      },
      {
        key: "token.detectionModes.darkvision.enabled",
        phase: "initial",
        priority: 0,
        type: "override",
        value: false,
      },
      {
        key: "token.detectionModes.lightPerception.enabled",
        phase: "initial",
        priority: 0,
        type: "override",
        value: false,
      },
      {
        key: "token.detectionModes.seeAll.enabled",
        phase: "initial",
        priority: 0,
        type: "override",
        value: false,
      },
      {
        key: "token.detectionModes.seeInvisibility.enabled",
        phase: "initial",
        priority: 0,
        type: "override",
        value: false,
      },
    ],
  },
  {
    id: "shocked",
    name: "ATORIA.Ruleset.Status_effect.Shocked.Label",
    img: "icons/svg/lightning.svg",
    description: "ATORIA.Ruleset.Status_effect.Shocked.Description",
  },
  {
    id: "concentration",
    name: "ATORIA.Ruleset.Status_effect.Concentration.Label",
    img: "systems/atoria/imgs/brain.svg",
    description: "ATORIA.Ruleset.Status_effect.Concentration.Description",
  },
  {
    id: "control",
    name: "ATORIA.Ruleset.Status_effect.Control.Label",
    img: "systems/atoria/imgs/puppet.svg",
    description: "ATORIA.Ruleset.Status_effect.Control.Description",
  },
  {
    id: "conductive",
    name: "ATORIA.Ruleset.Status_effect.Conductive.Label",
    img: "systems/atoria/imgs/lightning-arc.svg",
    description: "ATORIA.Ruleset.Status_effect.Conductive.Description",
  },
  {
    id: "dehydrated",
    name: "ATORIA.Ruleset.Status_effect.Dehydrated.Label",
    img: "systems/atoria/imgs/waterskin.svg",
    description: "ATORIA.Ruleset.Status_effect.Dehydrated.Description",
  },
  {
    id: "drunk",
    name: "ATORIA.Ruleset.Status_effect.Drunk.Label",
    img: "systems/atoria/imgs/beer-stein.svg",
    description: "ATORIA.Ruleset.Status_effect.Drunk.Description",
  },
  {
    id: "afraid",
    name: "ATORIA.Ruleset.Status_effect.Afraid.Label",
    img: "systems/atoria/imgs/dread.svg",
    description: "ATORIA.Ruleset.Status_effect.Afraid.Description",
  },
  {
    id: "burning",
    name: "ATORIA.Ruleset.Status_effect.Burning.Label",
    img: "systems/atoria/imgs/flame.svg",
    description: "ATORIA.Ruleset.Status_effect.Burning.Description",
    changes: [
      {
        key: "token.light.dim",
        phase: "initial",
        priority: 0,
        type: "upgrade",
        value: 2,
      },
    ],
  },
  {
    id: "numb",
    name: "ATORIA.Ruleset.Status_effect.Numb.Label",
    img: "systems/atoria/imgs/hand-bandage.svg",
    description: "ATORIA.Ruleset.Status_effect.Numb.Description",
  },
  {
    id: "enraged",
    name: "ATORIA.Ruleset.Status_effect.Enraged.Label",
    img: "systems/atoria/imgs/enrage.svg",
    description: "ATORIA.Ruleset.Status_effect.Enraged.Description",
  },
  {
    id: "evocation",
    name: "ATORIA.Ruleset.Status_effect.Evocation.Label",
    img: "systems/atoria/imgs/bolt-spell-cast.svg",
    description: "ATORIA.Ruleset.Status_effect.Evocation.Description",
  },
  {
    id: "tired",
    name: "ATORIA.Ruleset.Status_effect.Tired.Label",
    img: "systems/atoria/imgs/tired-eye.svg",
    description: "ATORIA.Ruleset.Status_effect.Tired.Description",
  },
  {
    id: "frostbite",
    name: "ATORIA.Ruleset.Status_effect.Frostbite.Label",
    img: "systems/atoria/imgs/snowflake-1.svg",
    description: "ATORIA.Ruleset.Status_effect.Frostbite.Description",
  },
  {
    id: "moist",
    name: "ATORIA.Ruleset.Status_effect.Moist.Label",
    img: "systems/atoria/imgs/water-drop.svg",
    description: "ATORIA.Ruleset.Status_effect.Moist.Description",
    changes: [
      {
        key: "system.resistance.fire",
        phase: "initial",
        priority: 0,
        type: "add",
        value: 1,
      },
      {
        key: "system.resistance.lightning",
        phase: "initial",
        priority: 0,
        type: "subtract",
        value: 1,
      },
    ],
  },
  {
    id: "immobilised",
    name: "ATORIA.Ruleset.Status_effect.Immobilised.Label",
    img: "icons/svg/net.svg",
    description: "ATORIA.Ruleset.Status_effect.Immobilised.Description",
  },
  {
    id: "disability",
    name: "ATORIA.Ruleset.Status_effect.Disability.Label",
    img: "systems/atoria/imgs/imprisoned.svg",
    description: "ATORIA.Ruleset.Status_effect.Disability.Description",
  },
  {
    id: "incited",
    name: "ATORIA.Ruleset.Status_effect.Incited.Label",
    img: "systems/atoria/imgs/angry-eyes.svg",
    description: "ATORIA.Ruleset.Status_effect.Incited.Description",
  },
  {
    id: "unconscious",
    name: "ATORIA.Ruleset.Status_effect.Unconscious.Label",
    img: "icons/svg/unconscious.svg",
    description: "ATORIA.Ruleset.Status_effect.Unconscious.Description",
  },
  {
    id: "invisible",
    name: "ATORIA.Ruleset.Status_effect.Invisible.Label",
    img: "icons/svg/invisible.svg",
    description: "ATORIA.Ruleset.Status_effect.Invisible.Description",
  },
  {
    id: "radiate",
    name: "ATORIA.Ruleset.Status_effect.Radiate.Label",
    img: "icons/svg/paralysis.svg",
    description: "ATORIA.Ruleset.Status_effect.Radiate.Description",
    changes: [
      {
        key: "token.light.bright",
        phase: "initial",
        priority: 0,
        type: "upgrade",
        value: 1,
      },
      {
        key: "token.light.dim",
        phase: "initial",
        priority: 0,
        type: "upgrade",
        value: 2,
      },
    ],
  },
  {
    id: "maimed",
    name: "ATORIA.Ruleset.Status_effect.Maimed.Label",
    img: "systems/atoria/imgs/broken-skull.svg",
    description: "ATORIA.Ruleset.Status_effect.Maimed.Description",
  },
  {
    id: "panic",
    name: "ATORIA.Ruleset.Status_effect.Panic.Label",
    img: "systems/atoria/imgs/run.svg",
    description: "ATORIA.Ruleset.Status_effect.Panic.Description",
  },
  {
    id: "petrified",
    name: "ATORIA.Ruleset.Status_effect.Petrified.Label",
    img: "systems/atoria/imgs/static-guard.svg",
    description: "ATORIA.Ruleset.Status_effect.Petrified.Description",
  },
  {
    id: "preparing",
    name: "ATORIA.Ruleset.Status_effect.Preparing.Label",
    img: "systems/atoria/imgs/gift-of-knowledge.svg",
    description: "ATORIA.Ruleset.Status_effect.Preparing.Description",
  },
  {
    id: "provoked",
    name: "ATORIA.Ruleset.Status_effect.Provoked.Label",
    img: "systems/atoria/imgs/confrontation.svg",
    description: "ATORIA.Ruleset.Status_effect.Provoked.Description",
  },
  {
    id: "slowed",
    name: "ATORIA.Ruleset.Status_effect.Slowed.Label",
    img: "systems/atoria/imgs/sticky-boot.svg",
    description: "ATORIA.Ruleset.Status_effect.Slowed.Description",
  },
  {
    id: "prone",
    name: "ATORIA.Ruleset.Status_effect.Prone.Label",
    img: "icons/svg/falling.svg",
    description: "ATORIA.Ruleset.Status_effect.Prone.Description",
  },
  {
    id: "rested",
    name: "ATORIA.Ruleset.Status_effect.Rested.Label",
    img: "icons/svg/sleep.svg",
    description: "ATORIA.Ruleset.Status_effect.Rested.Description",
  },
  {
    id: "bleeding",
    name: "ATORIA.Ruleset.Status_effect.Bleeding.Label",
    img: "systems/atoria/imgs/bleeding-wound.svg",
    description: "ATORIA.Ruleset.Status_effect.Bleeding.Description",
  },
  {
    id: "seduced",
    name: "ATORIA.Ruleset.Status_effect.Seduced.Label",
    img: "systems/atoria/imgs/charm.svg",
    description: "ATORIA.Ruleset.Status_effect.Seduced.Description",
  },
  {
    id: "silenced",
    name: "ATORIA.Ruleset.Status_effect.Silenced.Label",
    img: "icons/svg/silenced.svg",
    description: "ATORIA.Ruleset.Status_effect.Silenced.Description",
  },
  {
    id: "captivated",
    name: "ATORIA.Ruleset.Status_effect.Captivated.Label",
    img: "systems/atoria/imgs/hearts.svg",
    description: "ATORIA.Ruleset.Status_effect.Captivated.Description",
  },
  {
    id: "deaf",
    name: "ATORIA.Ruleset.Status_effect.Deaf.Label",
    img: "icons/svg/deaf.svg",
    description: "ATORIA.Ruleset.Status_effect.Deaf.Description",
  },
  {
    id: "terrified",
    name: "ATORIA.Ruleset.Status_effect.Terrified.Label",
    img: "icons/svg/terror.svg",
    description: "ATORIA.Ruleset.Status_effect.Terrified.Description",
  },
  {
    id: "dead",
    name: "ATORIA.Ruleset.Status_effect.Dead.Label",
    img: "icons/svg/skull.svg",
    description: "ATORIA.Ruleset.Status_effect.Dead.Description",
  },
];

RULESET.localized_effects = (status_effects) => {
  for (let status_effect of status_effects) {
    status_effect.description = game.i18n.localize(status_effect.description);
  }
  return status_effects;
};

RULESET.sort_effects = (status_effect_a, status_effect_b) => {
  return game.i18n
    .localize(status_effect_a.name)
    .localeCompare(game.i18n.localize(status_effect_b.name));
};

RULESET.localized_damage_type = (damage_type) => {
  damage_type =
    damage_type.charAt(0).toUpperCase() + damage_type.slice(1).toLowerCase();
  return game.i18n.localize(`ATORIA.Ruleset.Damage_type.${damage_type}`);
};

RULESET.ration_encumbrance = 0.5;

RULESET["default_values"] = class DefaultValues {
  static convert_tree_to_array(tree) {
    let result = [];
    if (Array.isArray(tree)) {
      return tree;
    } else {
      for (const key in tree) {
        result.push(
          this.convert_tree_to_array(tree[key]).map((path) => key + "." + path),
        );
      }
    }
    return result.flat();
  }

  static get_associated_skills() {
    let paths_list = [
      ...this.convert_tree_to_array(
        RULESET.character.getSkillsTree("player-character"),
      ),
      ...this.convert_tree_to_array(
        RULESET.character.getKnowledgesTree("player-character"),
      ),
    ];
    let result = {};
    for (const path of paths_list) {
      result[path] = RULESET.character.getSkillOrKnowledgeTitle(
        undefined,
        path,
      );
    }
    return result;
  }

  static get_opposed_skills() {
    const skill_list = {};
    for (const skill_path of RULESET.character.getOpposingSaves()) {
      skill_list[skill_path] = RULESET.character.getSkillOrKnowledgeTitle(
        undefined,
        skill_path,
      );
    }
    return skill_list;
  }
};

export default RULESET;
