import { parsePassiveItemEffects } from './spbiItemEffectParser.mjs';
import { buildPassiveEffect } from './spbiEffectBuilder.mjs';
import { getCapabilities } from './spbiCapabilities.mjs';
import { parseItemHeader, parseItemProperties, parseItemUses, splitItemPowers } from './spbiItemParser.mjs';
import { addItemActivities } from './spbiItemActivityBuilder.mjs';

const types = {
    weapon: ['weapon', ''], armor: ['equipment', ''], shield: ['equipment', 'shield'],
    'wondrous item': ['equipment', 'wondrous'], tattoo: ['equipment', 'wondrous'],
    ring: ['equipment', 'ring'], rod: ['equipment', 'rod'], wand: ['equipment', 'wand'],
    staff: ['equipment', 'wondrous'], potion: ['consumable', 'potion'],
    scroll: ['consumable', 'scroll'], 'spell scroll': ['consumable', 'scroll'],
    poison: ['consumable', 'poison'], ammunition: ['consumable', 'ammo'],
    bomb: ['consumable', 'wondrous'], oil: ['consumable', 'potion'], food: ['consumable', 'food'],
    'adventuring gear': ['loot', 'gear'], gemstone: ['loot', 'gem'], 'art object': ['loot', 'art'],
    'trade good': ['loot', 'trade'], container: ['container', ''], tool: ['tool', ''],
    'musical instrument': ['tool', 'music'], 'gaming set': ['tool', 'game'], "artisan's tools": ['tool', 'art']
};
const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = { plate: 'platearmor', halfplate: 'halfplatearmor', leather: 'leatherarmor',
    studded: 'studdedleatherarmor', studdedleather: 'studdedleatherarmor', padded: 'paddedarmor',
    hide: 'hidearmor', splint: 'splintarmor', crossbowhand: 'handcrossbow',
    crossbowlight: 'lightcrossbow', crossbowheavy: 'heavycrossbow' };
const canonical = value => aliases[normalize(value)] || normalize(value);
const genericBase = /^(?:any\b|all\b|a\s+|an\s+)|\bor\b/i;

async function findBase(parsed, rules) {
    const pack = game.packs.get(rules === '2014' ? 'dnd5e.items' : 'dnd5e.equipment24');
    if (!pack) return null;
    const allowed = {
        weapon: ['weapon'], armor: ['equipment'], shield: ['equipment'],
        staff: ['weapon', 'equipment'], 'wondrous item': ['equipment', 'container', 'tool'], 'adventuring gear': ['equipment', 'loot', 'container', 'tool', 'consumable'],
        container: ['container'], tool: ['tool'], "artisan's tools": ['tool'],
        'musical instrument': ['tool'], 'gaming set': ['tool']
    }[parsed.kind];
    if (!allowed || (parsed.kind === 'wondrous item' && !parsed.base)) return null;
    let base = parsed.base || (parsed.kind === 'shield' ? 'shield' : parsed.name.replace(/\s*,?\s*\+[123]$/, '').replace(/^\+[123]\s+/, ''));
    if (genericBase.test(base) || /[\/]/.test(base)) return null;
    // Request whole parent fields: projecting a child into an indexed scalar can fail on the server.
    const index = await pack.getIndex({ fields: ['system.type', 'system.source', 'system.rarities', 'system.rarity', 'system.properties'] });
    const candidates = index.filter(entry => allowed.includes(entry.type) &&
        (!entry.system?.source?.rules || entry.system.source.rules === rules) &&
        !entry.system?.rarities?.length && !entry.system?.rarity && !entry.system?.properties?.includes('mgc') &&
        (canonical(entry.name) === canonical(base) || (entry.system?.type?.baseItem && canonical(entry.system.type.baseItem) === canonical(base))));
    // Never choose between different matching base items, or use a magic item as a base.
    const exact = candidates.filter(entry => canonical(entry.name) === canonical(base));
    const matches = exact.length ? exact : candidates;
    if (matches.length !== 1) return null;
    const doc = await pack.getDocument(matches[0]._id);
    const data = doc?.toObject();
    if (!data || !allowed.includes(data.type) || data.system.rarities?.length || data.system.rarity || data.system.properties?.includes('mgc')) return null;
    if (data.system.source?.rules && data.system.source.rules !== rules) return null;
    if (parsed.kind === 'armor' && !['light', 'medium', 'heavy', 'shield'].includes(data.system.type?.value)) return null;
    if (parsed.kind === 'shield' && data.system.type?.value !== 'shield') return null;
    return data;
}

const weaponProperties = { ammunition: 'amm', finesse: 'fin', heavy: 'hvy', light: 'lgt', loading: 'lod', reach: 'rch', thrown: 'thr', 'two-handed': 'two', versatile: 'ver', returning: 'ret', silvered: 'sil', adamantine: 'ada', special: 'spc', firearm: 'fir' };

function applyProperties(system, type, parsed, warnings) {
    const properties = parseItemProperties(parsed);
    if (properties.conflictingBonus) warnings.push('Conflicting magical bonuses in name and description. Review manually.');
    for (const key of ['weight', 'price', 'quantity']) if (properties[key] !== undefined) system[key] = properties[key];
    const setProperty = (key, enabled = true) => {
        const values = new Set(system.properties || []);
        if (enabled) values.add(key); else values.delete(key);
        system.properties = [...values];
    };
    if (type === 'weapon' || (type === 'consumable' && parsed.kind === 'ammunition')) {
        if (properties.weaponBonus) {
            system.magicalBonus = properties.weaponBonus;
            setProperty('mgc');
        }
        if (type === 'weapon' && properties.damage) (system.damage ??= {}).base = properties.damage;
        if (type === 'consumable' && properties.ammoDamage) {
            (system.damage ??= {}).base = properties.ammoDamage;
            system.damage.replace = properties.ammoReplace;
        } else if (type === 'consumable' && properties.damage) warnings.push('Ammunition damage could be additive or replace weapon damage. Review manually.');
    }
    if (type === 'weapon') {
        if (properties.weaponType) (system.type ??= {}).value = properties.weaponType;
        if (properties.properties) for (const value of properties.properties) {
            const key = weaponProperties[value.replace(/\s*\(.*\)$/, '')];
            if (key) setProperty(key);
        }
        if (properties.versatile) (system.damage ??= {}).versatile = properties.versatile;
        else if (properties.versatileFormula && system.damage?.base?.types?.length) {
            const [number, denomination] = properties.versatileFormula.split('d').map(Number);
            system.damage.versatile = { number, denomination, types: [...system.damage.base.types], bonus: '', custom: { enabled: false, formula: '' } };
        }
        if (properties.versatile || system.damage?.versatile?.number) setProperty('ver');
        if (properties.range || properties.reach !== undefined) {
            if (system.range?.units && system.range.units !== 'ft' && !properties.range) warnings.push('Explicit reach uses feet but the base range uses different units. Review manually.');
            else {
                if (properties.range) {
                    if (system.range?.units && system.range.units !== 'ft') delete system.range.reach;
                    system.range = { ...system.range, ...properties.range };
                }
                if (properties.reach !== undefined) system.range = { ...system.range, reach: properties.reach, units: 'ft' };
            }
        }
        if (properties.mastery && system.source.rules === '2024') system.mastery = properties.mastery;
        if (properties.extraDamage.length) {
            const attacks = Object.values(system.activities || {}).filter(a => a.type === 'attack' && a.damage?.includeBase !== false && a.attack?.type?.classification !== 'spell');
            if (!attacks.length && system.damage?.base?.number && system.type?.value) {
                const id = foundry.utils.randomID();
                const attack = { _id: id, type: 'attack', damage: { includeBase: true, parts: [] } };
                (system.activities ??= {})[id] = attack;
                attacks.push(attack);
            }
            for (const attack of attacks) {
                const parts = (attack.damage ??= {}).parts ??= [];
                for (const part of properties.extraDamage) if (!parts.some(p => p.number === part.number && p.denomination === part.denomination && p.types?.length === 1 && p.types[0] === part.types[0] && !p.bonus && !p.custom?.enabled)) parts.push(structuredClone(part));
            }
            if (!attacks.length) warnings.push('Additional weapon damage recognized, but no base attack could be configured. Review manually.');
        }
    }
    if (type === 'equipment' && (['armor', 'shield'].includes(parsed.kind) || ['light', 'medium', 'heavy', 'shield'].includes(system.type?.value))) {
        if (properties.armorType) (system.type ??= {}).value = properties.armorType;
        for (const property of properties.properties || []) if (property === 'adamantine') setProperty('ada');
        if (properties.armor) {
            Object.assign(system.armor ??= {}, properties.armor);
            if (system.type?.value === 'heavy' || system.type?.value === 'shield') system.armor.dex = 0;
        }
        if (properties.armorBonus) {
            (system.armor ??= {}).magicalBonus = properties.armorBonus;
            setProperty('mgc');
        }
        if (properties.strength !== undefined) system.strength = properties.strength;
        if (properties.stealthDisadvantage !== undefined) setProperty('stealthDisadvantage', properties.stealthDisadvantage);
    }
}

// Configure the shared native pool, never attach costs to inherited attacks or other powers by guesswork.
function applyUses(system, type, parsed, warnings) {
    const resource = parseItemUses({ ...parsed, description: splitItemPowers(parsed.description).map(section => /^(?:charges?|doses|recharge|recovery)$/i.test(section.name) && (section.stat || /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i.test(section.text)) ? `${section.name}: ${section.text}` : section.text).join('\n') });
    warnings.push(...resource.warnings);
    if (type === 'consumable' && system.type?.value === 'ammo' && !resource.capacity && !resource.ambiguous) {
        // Core decrements ammunition quantity on the attack roll, independently of Item Uses.
        system.uses ??= { max: '', spent: 0, recovery: [] };
        system.uses.autoDestroy = true;
        return;
    }
    if (resource.ambiguous || (!resource.capacity && !resource.singleUse)) return resource;
    if (!['weapon', 'equipment', 'consumable', 'tool'].includes(type)) {
        warnings.push('This item type does not expose a supported uses pool. Review manually.');
        return { ...resource, unavailable: true };
    }
    if (!resource.singleUse && system.uses?.max && Object.values(system.activities || {}).some(a => a.consumption?.targets?.some(t => t.type === 'itemUses' && !t.target))) {
        warnings.push('The base item already consumes its own uses. The new pool was not merged; configure it manually.');
        return { ...resource, unavailable: true };
    }
    const periods = { shortRest: 'sr', longRest: 'lr', day: 'day', dawn: 'dawn', dusk: 'dusk' };
    system.uses = {
        max: String(resource.capacity ?? 1), spent: 0,
        recovery: resource.recovery.map(({ when, formula }) => ({ period: periods[when], type: formula === null ? 'recoverAll' : 'formula', formula: formula ?? '' }))
    };
    if (type === 'consumable') system.uses.autoDestroy = resource.singleUse === true || resource.kind === 'doses';
    if (!resource.costs.length) return resource;
    // Manual fallback until a power can be associated with the corresponding cost.
    // Separate cost choices deliberately use the same itemUses pool, not independent activityUses pools.
    for (const cost of resource.costs) {
        const id = foundry.utils.randomID();
        const name = resource.singleUse ? 'Consume (Manual)' : resource.kind === 'doses' ? 'Consume 1 Dose (Manual)' : resource.kind === 'charges'
            ? `Spend ${resource.variableMax ? `1–${resource.variableMax}` : cost} Charge${cost === 1 && !resource.variableMax ? '' : 's'} (Manual)` : 'Use (Manual)';
        // Do not duplicate an inherited activity already configured to consume this item.
        if (!resource.variableMax && Object.values(system.activities || {}).some(a => a.consumption?.targets?.some(t => t.type === 'itemUses' && !t.target && String(t.value) === String(cost)))) continue;
        (system.activities ??= {})[id] = {
            _id: id, type: 'utility', name,
            activation: { type: { action: 'action', 'bonus action': 'bonus', reaction: 'reaction' }[resource.activation] || 'special', value: resource.activation ? 1 : null },
            consumption: {
                spellSlot: false,
                scaling: resource.variableMax ? { allowed: true, max: String(resource.variableMax) } : { allowed: false },
                targets: [{ type: 'itemUses', target: '', value: String(cost), ...(resource.variableMax ? { scaling: { mode: 'amount', formula: '1' } } : {}) }]
            },
            description: { chatFlavor: 'Resource consumption only. Resolve the item’s power according to its description.' }
        };
    }
    return resource;
}

const escapeHTML = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function buildItem(text, folder) {
    const parsed = parseItemHeader(text);
    if (!parsed) return null;
    const rules = game.settings.get('dnd5e', 'rulesVersion') === 'legacy' ? '2014' : '2024';
    const [defaultType, subtype] = types[parsed.kind];
    const base = await findBase(parsed, rules);
    const type = base?.type || defaultType;
    // Preserve only the mundane mechanics, not the identity of the source document.
    const system = base ? structuredClone(base.system) : {};
    for (const key of ['identifier', 'source', 'description', 'rarity', 'rarities', 'attunement', 'attuned', 'equipped', 'container', 'quantity', 'identified', 'unidentified']) delete system[key];
    if (parsed.rarities.length || parsed.attunement) delete system.price;
    if (!base && (subtype || type === 'weapon' || parsed.kind === 'armor')) system.type = { value: subtype };
    if (!base && parsed.kind === 'weapon') {
        const category = parsed.base.match(/^(?:any\s+)?(simple|martial)\s+(melee|ranged)(?:\s+weapon)?$/i);
        if (category) system.type.value = category[1].toLowerCase() + category[2][0].toUpperCase();
    }
    if (!base && parsed.kind === 'armor') {
        const category = parsed.base.match(/^(?:any\s+)?(light|medium|heavy)(?:\s+armor)?$/i)?.[1];
        if (category) system.type = { value: category.toLowerCase() };
    }
    if (!base && parsed.kind === 'poison' && /^(contact|ingested|inhaled|injury)$/i.test(parsed.base)) system.type.subtype = parsed.base.toLowerCase();
    if (!base && parsed.kind === 'ammunition') {
        const ammo = { arrow: 'arrow', arrows: 'arrow', crossbowbolt: 'crossbowBolt', crossbowbolts: 'crossbowBolt', slingbullet: 'slingBullet', blowgunneedle: 'blowgunNeedle', firearmbullet: 'firearmBullet', energycell: 'energyCell' }[normalize(parsed.base)];
        if (ammo) system.type.subtype = ammo;
    }
    system.rarities = parsed.rarities;
    // dnd5e clears attunement on items without the magical property.
    if (parsed.rarities.length || parsed.attunement) system.properties = [...new Set([...(system.properties || []), 'mgc'])];
    system.source = { rules };
    system.quantity = 1;
    if (['weapon', 'equipment', 'consumable', 'tool', 'container'].includes(type)) {
        system.attunement = parsed.attunement ? 'required' : '';
        system.attuned = false;
        system.equipped = false;
    }
    // The full header preserves base choices, attunement restrictions and other unparsed details.
    system.description = { value: `<p><em>${escapeHTML(parsed.header)}</em></p>${parsed.description.split('\n').map(line => `<p>${escapeHTML(line)}</p>`).join('')}` };
    const warnings = [];
    applyProperties(system, type, parsed, warnings);
    const existing = new Set(Object.keys(system.activities || {}));
    const resource = applyUses(system, type, parsed, warnings);
    const manualIds = Object.keys(system.activities || {}).filter(id => !existing.has(id));
    const passiveGroups = parsePassiveItemEffects(parsed, system, type);
    const effects = structuredClone(base?.effects || []).map(effect => ({ ...effect, origin: null }));
    for (const group of passiveGroups) {
        const effect = buildPassiveEffect({name:parsed.name,img:base?.img}, group, getCapabilities(), foundry.utils.randomID, system.properties?.includes('mgc') === true, effects);
        if (effect) effects.push(effect);
    }
    await addItemActivities(system, type, parsed, resource, manualIds, warnings, passiveGroups, effects);
    if (resource?.capacity && !resource.unavailable && !resource.costs.length && !Object.values(system.activities || {}).some(a => a.consumption?.targets?.some(t => t.type === 'itemUses' && !t.target))) warnings.push('Uses pool configured; assign the appropriate cost to each Activity manually.');
    if (!base && (['weapon', 'armor', 'shield', 'staff'].includes(parsed.kind) || parsed.base && ['tool', 'container', 'adventuring gear'].includes(parsed.kind))) warnings.push('No unambiguous base item found for the selected rules version. Review the item mechanics manually.');
    if (parsed.attunement && type === 'loot') warnings.push('This item type does not support attunement; review its classification.');
    if (parsed.restriction) warnings.push('Attunement restriction preserved in the description; it is not automatically enforced.');
    return { data: { name: parsed.name, type, folder, system, ...(base?.img ? { img: base.img } : {}), ...(effects.length ? { effects } : {}) }, warnings };
}
