import ruleset from "./ruleset.mjs";

export const preloadHandlebarsTemplates = async function () {
  const paths = {};
  const v2_commons_partials = [
    "simple-header.hbs",
    "attribute-display.hbs",
    "cost-display.hbs",
    "cost-input.hbs",
    "time-limitation-display.hbs",
    "time-limitation-input.hbs",
    "rollfield-input.hbs",
    "rollfield-display.hbs",
    "textarea-input.hbs",
    "alteration-display.hbs",
  ];
  const v2_actors_partials = [
    "effect-line-display.hbs",
    "item-line-display.hbs",
    "item-inventory-line-display.hbs",
    "item-actable-line-display.hbs",
    "item-actable-modifier-line-display.hbs",
    "item-feature-line-display.hbs",
    "item-effect-line-display.hbs",
    "item-preserve-edit-display.hbs",
    "coins-display.hbs",
    "skill-display.hbs",
    "skill-cat-display.hbs",
    "skill-group-display.hbs",
    "skill-type-display.hbs",
    "armor-display.hbs",
    "resistance-display.hbs",
    "item-header-bar.hbs",
    "keywords-recap.hbs",
  ];
  const v2_items_partials = ["skill-alteration-input.hbs"];
  const v2_tooltips_partials = [
    "cost-tooltip.hbs",
    "time-limitation-tooltip.hbs",
    "supplementary-tooltip.hbs",
    "feature-tooltip.hbs",
  ];
  const v2_chat_message_partials = [
    "related-items.hbs",
    "used-features.hbs",
    "used-actable-modifiers.hbs",
    "used-supplementaries.hbs",
    "used-keywords.hbs",
    "recap-content.hbs",
  ];
  for (const path of v2_commons_partials) {
    paths[`atoria.v2.commons_partials.${path.replace(".hbs", "")}`] =
      `systems/atoria/templates/v2/commons_parts/${path}`;
  }
  for (const path of v2_actors_partials) {
    paths[`atoria.v2.actors_partials.${path.replace(".hbs", "")}`] =
      `systems/atoria/templates/v2/actors/parts/${path}`;
  }
  for (const path of v2_items_partials) {
    paths[`atoria.v2.items_partials.${path.replace(".hbs", "")}`] =
      `systems/atoria/templates/v2/items/parts/${path}`;
  }
  for (const path of v2_tooltips_partials) {
    paths[`atoria.v2.tooltips_partials.${path.replace(".hbs", "")}`] =
      `systems/atoria/templates/v2/tooltips/parts/${path}`;
  }
  for (const path of v2_chat_message_partials) {
    paths[`atoria.v2.chat_messages_partials.${path.replace(".hbs", "")}`] =
      `systems/atoria/templates/v2/chat_messages/parts/${path}`;
  }

  return foundry.applications.handlebars.loadTemplates(paths);
};

function _cleanLines(text) {
  text = Handlebars.Utils.escapeExpression(text);
  text = text.replace(/(\r\n|\n|\r)/gm, "&#10;");
  return new Handlebars.SafeString(text);
}

function _isEmpty(element) {
  if (Array.isArray(element)) return element.length === 0;
  if (typeof element === "string" || element instanceof String)
    return element.length === "";
  if (element !== null && typeof element === "object")
    return Object.keys(element).length === 0;
  return element === null || element === undefined;
}

function _percentage(number_a, number_b) {
  if (Number(number_b) === 0) return 0;
  const percentage = (Number(number_a) / Number(number_b)) * 100.0;
  return Math.clamp(percentage, 0.0, 100.0);
}

function _getProperty(object, property_path) {
  return foundry.utils.getProperty(
    object,
    property_path.string ?? property_path,
  );
}

function _getPropertyOwn(object, property_path) {
  let val = foundry.utils.getProperty(
    object,
    property_path.string ?? property_path,
  );

  if (typeof val === "object" && !Array.isArray(val) && val !== null) {
    if (val["_own"] != undefined) {
      val = val["_own"];
    } else {
      val = undefined;
    }
  }

  return val;
}

function _getField(objet, field_path) {
  return objet.getField(field_path.string ?? field_path);
}

function _includes(array, element) {
  if (!array) return false;
  element = typeof element === "string" ? element : element.string;
  return array.includes(element);
}

function _enhancedNumberFormat(value, options) {
  const originalValue = value;
  const dec = options.hash.decimals ?? 0;
  const sign = options.hash.sign || false;
  if (typeof value === "string" || value == null) value = parseFloat(value);
  if (Number.isNaN(value)) {
    console.warn("An invalid value was passed to enhancedNumberFormat:", {
      originalValue,
      valueType: typeof originalValue,
      options,
    });
  }
  let strVal =
    sign && value >= 0 ? `+${+value.toFixed(dec)}` : +value.toFixed(dec);
  return new Handlebars.SafeString(strVal);
}

function _oneOf(value, ...options) {
  options.pop();
  const validValues = options;
  return validValues.includes(value);
}

function _tooltipToDataset(tooltip) {
  return {
    tooltip,
  };
}

function _toDataset(args) {
  return args.hash;
}

function _readonly(value) {
  if (value) return Handlebars.SafeString('readonly="readonly"');
  return "";
}

function _sum(...args) {
  args.pop();
  return args.reduce((elem, acc) => acc + elem, 0);
}

function _arraytize(...args) {
  args.pop();
  return args;
}

function _boolDictToStringArray(dict) {
  const active_keys = [];
  for (let key of Object.keys(dict)) {
    if (dict[key]) active_keys.push(key);
  }
  return active_keys;
}

function _pluralize(localize_string, amount) {
  const result_string = localize_string + (amount > 1 ? "_pl" : "");
  return result_string;
}

function _split(string, delimiter) {
  return string.split(delimiter);
}

function _localizeDamage(type) {
  return ruleset.localized_damage_type(type);
}

function _brNewLines(text) {
  const htmlResult = text
    .split(/\n/)
    .map((line) => Handlebars.Utils.escapeExpression(line))
    .join("<br>");
  return new Handlebars.SafeString(htmlResult);
}

function _shorten(localize_string) {
  const result_string = localize_string + "_shrt";
  return result_string;
}

function _multiplyString(string, amount) {
  let repeat_amount = Number(amount);
  if (isNaN(repeat_amount)) {
    repeat_amount = 1;
  }
  return (string.string ?? string).repeat(repeat_amount);
}

function _concat(string_1, string_2) {
  return string_1 + string_2;
}

export const registerHandlebarsHelpers = async function () {
  Handlebars.registerHelper({
    cleanLines: _cleanLines,
    isEmpty: _isEmpty,
    percentage: _percentage,
    getProperty: _getProperty,
    getPropertyOwn: _getPropertyOwn,
    getField: _getField,
    includes: _includes,
    enhancedNumberFormat: _enhancedNumberFormat,
    oneOf: _oneOf,
    tooltipToDataset: _tooltipToDataset,
    toDataset: _toDataset,
    readonly: _readonly,
    sum: _sum,
    arraytize: _arraytize,
    boolDictToStringArray: _boolDictToStringArray,
    pluralize: _pluralize,
    split: _split,
    localizeDamage: _localizeDamage,
    brNewLines: _brNewLines,
    shorten: _shorten,
    multiplyString: _multiplyString,
  });
};
