// Interpret the header independently of the Foundry data model.
const kinds = ['adventuring gear', 'wondrous item', 'art object', 'trade good', 'musical instrument', 'gaming set', "artisan's tools", 'spell scroll', 'ammunition', 'container', 'gemstone', 'weapon', 'armor', 'shield', 'potion', 'poison', 'scroll', 'ring', 'rod', 'staff', 'wand', 'bomb', 'oil', 'food', 'tool', 'tattoo'];
const headerPattern = new RegExp(`^(${kinds.join('|')})(?=\\s|,|\\(|$)(.*)$`, 'i');
const stripMarkup = text => text.trim().replace(/^#{1,6}\s+/, '').replace(/^[*_]+|[*_]+$/g, '').trim();

export function parseItemHeader(text) {
    const lines = text.split(/\r?\n/).filter(line => line.trim());
    const name = stripMarkup(lines.shift() || '');
    let header = stripMarkup(lines.shift() || '');
    if (/^\(?requires attunement\b/i.test(stripMarkup(lines[0] || ''))) header += ` ${stripMarkup(lines.shift())}`;
    const normalized = header.replace(/\*\*|__/g, '').replace(/’/g, "'");
    const match = normalized.match(headerPattern);
    if (!name || !match) return null;
    const kind = match[1].toLowerCase();
    let tail = match[2].trim();
    const baseMatch = tail.match(/^\((?!requires attunement\b)([^()]*)\)/i);
    if (baseMatch) tail = tail.slice(baseMatch[0].length).trim();
    const rarities = [];
    let rarityMatch;
    while ((rarityMatch = tail.match(/^,?\s*(?:(?:or|and)\s+)?(very rare|uncommon|common|rare|legendary|artifact)\b/i))) {
        const rarity = rarityMatch[1].toLowerCase();
        rarities.push(rarity === 'very rare' ? 'veryRare' : rarity);
        tail = tail.slice(rarityMatch[0].length).trim();
    }
    const attunement = tail.match(/^,?\s*\(?requires attunement\b([^()]*)\)?/i);
    return { name, header, kind, base: baseMatch?.[1].trim() || '',
        rarities: [...new Set(rarities)],
        attunement: Boolean(attunement), restriction: attunement?.[1].trim() || '',
        description: lines.join('\n') };
}

// Only explicit stat lines and unqualified, item-local bonuses are automated.
export function parseItemProperties(item) {
    const text = item.description.replace(/[’‘]/g, "'").replace(/\*\*|__/g, '');
    const field = label => text.match(new RegExp(`^\\s*(?:[-•]\\s*)?(?:${label})\\s*:\\s*(.+)$`, 'im'))?.[1].trim();
    const result = {};
    const number = '(\\d+(?:\\.\\d+)?)';
    const weight = field('weight')?.match(new RegExp(`^${number}\\s*(lb(?:s)?\\.?|pounds?|kg|kilograms?)$`, 'i'));
    if (weight) result.weight = { value: Number(weight[1]), units: /^(kg|kilo)/i.test(weight[2]) ? 'kg' : 'lb' };
    const price = field('price|cost')?.match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)$/i);
    if (price) result.price = { value: Number(price[1].replace(/,/g, '')), denomination: price[2].toLowerCase() };
    const quantity = field('quantity')?.match(/^\d+$/);
    if (quantity) result.quantity = Number(quantity[0]);
    const namedBonus = item.name.match(/(?:^\+([123])\s+|,?\s+\+([123])$)/);
    const weaponBonus = /^(?:while (?:holding|wielding) this (?:magic |magical )?(?:weapon|sword),\s*)?you gain a \+([123]) bonus to attack and damage rolls made with this (?:magic |magical )?(?:weapon|sword|bow|axe|dagger|staff|crossbow|hammer|mace|spear|blade|rapier|club)\.?$/i;
    const armorBonus = /^(?:while (?:wearing|wielding) this (?:magic |magical )?(?:armor|shield),\s*you (?:gain|have)|you have|you gain) a \+([123]) bonus to (?:AC|armor class)(?: while (?:wearing|wielding) this (?:magic |magical )?(?:armor|shield))?\.?$/i;
    const activated = /\b(?:command word|as (?:an action|a bonus action|a reaction)|expend[s]? (?:a|one|\d+) charges?|while (?:the |this )?(?:weapon|sword|blade) is (?:ignited|ablaze|active)|for the next \d+|until the (?:start|end) of)\b/i;
    const sentences = splitItemPowers(item.description).filter(section => !activated.test(`${section.name} ${section.text.replace(/[’‘]/g, "'").replace(/\*\*|__/g, '')}`)).flatMap(section => section.text.replace(/[’‘]/g, "'").replace(/\*\*|__/g, '').split(/(?<=[.!?])\s+|\n/).map(s => s.trim()));
    const bonuses = pattern => [...new Set([namedBonus?.[1] || namedBonus?.[2], ...sentences.map(s => s.match(pattern)?.[1])].filter(Boolean))];
    const weaponBonuses = bonuses(weaponBonus), armorBonuses = bonuses(armorBonus);
    result.weaponBonus = weaponBonuses.length === 1 ? weaponBonuses[0] : undefined;
    result.armorBonus = armorBonuses.length === 1 ? armorBonuses[0] : undefined;
    result.conflictingBonus = weaponBonuses.length > 1 || armorBonuses.length > 1;
    const damageTypes = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
    const damagePattern = `^(\\d+)d(\\d+)\\s+(${damageTypes})(?:\\s+damage)?$`;
    const damage = value => {
        const match = value?.match(new RegExp(damagePattern, 'i'));
        return match && { number: Number(match[1]), denomination: Number(match[2]), types: [match[3].toLowerCase()], bonus: '', custom: { enabled: false, formula: '' } };
    };
    result.damage = damage(field('damage|base damage'));
    result.ammoDamage = damage(field('additional damage|replacement damage'));
    result.ammoReplace = Boolean(field('replacement damage'));
    result.versatile = damage(field('versatile damage|versatile'));
    const category = field('weapon type|weapon category|category')?.match(/^(simple|martial)\s+(melee|ranged)(?:\s+weapon)?$/i);
    if (category) result.weaponType = category[1].toLowerCase() + category[2][0].toUpperCase();
    const armorType = field('armor type|armor category|category')?.match(/^(light|medium|heavy)(?:\s+armor)?$|^(shield)$/i);
    if (armorType) result.armorType = (armorType[1] || armorType[2]).toLowerCase();
    const properties = field('properties|weapon properties');
    if (properties) result.properties = properties.split(/[,;](?![^()]*\))/).map(p => p.trim().toLowerCase());
    const versatile = result.properties?.map(p => p.match(/^versatile\s*\((\d+d\d+)\)$/)).find(Boolean);
    if (!result.versatile && versatile) result.versatileFormula = versatile[1];
    const range = (field('range') || result.properties?.map(p => p.match(/^(?:thrown|ammunition)\s*\((?:range\s+)?(\d+\s*\/\s*\d+)(?:\s*(?:ft\.?|feet))?\)$/)?.[1]).find(Boolean)?.concat(' ft'))?.match(/^(\d+)(?:\s*\/\s*(\d+))?\s*(?:ft\.?|feet|foot)$/i);
    if (range) result.range = { value: Number(range[1]), long: range[2] ? Number(range[2]) : null, units: 'ft' };
    const reach = field('reach')?.match(/^(\d+)\s*(?:ft\.?|feet|foot)$/i);
    if (reach) result.reach = Number(reach[1]);
    const mastery = field('mastery|weapon mastery')?.match(/^(cleave|graze|nick|push|sap|slow|topple|vex)$/i);
    if (mastery) result.mastery = mastery[1].toLowerCase();
    const ac = field('AC|armor class')?.match(/^(\+?\d+)(?:\s*\+\s*(?:Dex(?:terity)?)(?:\s+modifier)?(?:\s*\(max(?:imum)?\s*\+?(\d+)\))?)?$/i);
    if (ac) result.armor = { value: Number(ac[1]), ...(/\+\s*dex/i.test(ac[0]) ? { dex: ac[2] ? Number(ac[2]) : null } : {}) };
    const strength = field('strength|strength requirement')?.match(/^(?:str\s*)?(\d+)$/i);
    if (strength) result.strength = Number(strength[1]);
    const stealth = field('stealth')?.match(/^(disadvantage|normal|none)$/i);
    if (stealth) result.stealthDisadvantage = stealth[1].toLowerCase() === 'disadvantage';
    // Do not match conditional, critical, activated or creature-specific damage.
    result.extraDamage = sentences.map(s => s.match(new RegExp(`^(?:this (?:magic |magical )?(?:weapon|sword|bow|axe|dagger|staff|crossbow|hammer|mace|spear|blade|rapier|club)|the (?:weapon|sword|bow|axe|dagger|staff|crossbow|hammer|mace|spear|blade|rapier|club)) deals (?:an? )?(?:additional|extra) (\\d+d\\d+ (?:${damageTypes})) damage(?: on (?:a|every) hit)?\\.?$`, 'i'))?.[1]).filter(Boolean).map(damage);
    const onHit = new RegExp(`^(?:when you hit (?:a creature|a target) with this (?:magic |magical )?(?:weapon|sword|bow|axe|dagger|staff|crossbow|hammer|mace|spear|blade|rapier|club),|on a hit with this (?:magic |magical )?(?:weapon|sword|bow|axe|dagger|staff|crossbow|hammer|mace|spear|blade|rapier|club),) (?:the target takes|you deal) (?:an? )?(?:additional|extra) (\\d+d\\d+ (?:${damageTypes})) damage\\.?$`, 'i');
    result.extraDamage.push(...sentences.map(s => s.match(onHit)?.[1]).filter(Boolean).map(damage));
    return result;
}

// A resource pool belongs to the item; a cost belongs to a particular use.
export function parseItemUses(item) {
    const text = item.description.replace(/[’‘]/g, "'").replace(/\*\*|__/g, '');
    const clauses = text.split(/(?<=[.!?])\s+|\n/).map(s => s.trim().replace(/^[-•]\s*/, '').replace(/\.$/, ''));
    const words = { a: 1, an: 1, once: 1, twice: 2, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
    const count = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an?)';
    const asNumber = value => words[value.toLowerCase()] ?? Number(value);
    const unique = values => [...new Set(values)];
    const positive = n => Number.isSafeInteger(n) && n > 0;
    const subject = '(?:(?:this|the|these|those) (?:[a-z-]+ ){0,3}(?:items?|objects?|wands?|rods?|staff|staves|rings?|weapons?|swords?|blades?|armor|shields?|amulets?|talismans?|cloaks?|belts?|books?|orbs?|gems?|crystals?|instruments?|figurines?|devices?|potions?|bottles?|vials?|scrolls?|containers?|tools?|tattoos?|oils?|bombs?|boots?|shoes?|gloves?|gauntlets?|bracers?|goggles?|helmets?|hats?|robes?|necklaces?|pendants?|earrings?|slippers?)|it|they)';
    const capacityStat = new RegExp(`^charges\\s*:\\s*(${count})(?:\\s+charges?(?: for the following (?:properties|powers|abilities))?)?$`, 'i');
    const capacityProse = new RegExp(`^${subject} (?:(?:has|have) (?:a maximum of |up to )?|holds? |can hold up to )(${count})\\s+charges?\\b(?=$|\\s+for the following (?:properties|powers|abilities)\\b|\\s*,?\\s*(?:(?:all|each) of )?(?:which|that)\\b|\\s*,?\\s*and (?:(?:it|they)\\b|(?:regains?|recovers?|replenishes?|recharges?)\\b)|\\s*;)`, 'i');
    const capacities = unique(clauses.flatMap(s => {
        const match = s.match(capacityStat) || s.match(capacityProse);
        return match ? [asNumber(match[1])].filter(positive) : [];
    }));
    const result = { warnings: [], costs: [], recovery: [] };
    const period = value => {
        if (/short.*long/i.test(value)) return ['shortRest', 'longRest'];
        if (/short/i.test(value)) return ['shortRest'];
        if (/long/i.test(value)) return ['longRest'];
        if (/dawn|sunrise/i.test(value)) return ['dawn'];
        if (/dusk|sunset/i.test(value)) return ['dusk'];
        return ['day'];
    };
    const rest = '(?:short(?: or long)?|long) rest';
    const frequency = `(?:${rest}|day)`;
    const frequencyPattern = new RegExp(`\\b(once|twice|${count} times?) (?:per|each|a) (${frequency})\\b`, 'i');
    const limited = clauses.filter(s => /^(?:once|twice|\d+ times|\w+ times)\b|^(?:you (?:can|may)|(?:this|the) (?:item|object|wand|rod|staff|ring|weapon|device) can be used)\b/i.test(s))
        .flatMap(s => {
            const match = s.match(frequencyPattern);
            if (!match || !(/^(?:once|twice|\d+ times|\w+ times)\b/i.test(s) || /(?:rest|day)$/i.test(s))) return [];
            if (!/^(?:you (?:can|may)|(?:this|the) (?:item|object|wand|rod|staff|ring|weapon|device) can be used)\b/i.test(s) && !/^.*?(?:rest|day),?\s+you (?:can|may)\b/i.test(s)) return [];
            if (/\b(?:target|creature|enemy) (?:can|may|must)\b/i.test(s)) return [];
            const max = asNumber(match[1].replace(/ times?$/i, ''));
            return positive(max) ? [{ max, periods: period(match[2]) }] : [];
        });
    if (capacities.length > 1) {
        result.warnings.push('Conflicting charge capacities. Configure uses manually.');
        result.ambiguous = true;
        return result;
    }
    if (capacities.length) {
        result.capacity = capacities[0];
        result.kind = 'charges';
        const recoveryTime = `(?:daily\\s+)?(?:at (?:dawn|dusk|sunrise|sunset|midnight)|each day|daily|(?:at the end of|after|when you finish|when you complete) (?:a |each )?${rest})`;
        const recoveryAmount = `(?:all(?: of)?(?: (?:its|their))?(?: (?:expended|spent))?|(?:\\d*d\\d+(?:\\s*\\+\\s*\\d+)?|${count})(?: (?:of (?:its|their) )?(?:expended|spent))?)`;
        const recover = new RegExp(`^(?:${subject} (?:regains?|recovers?|replenishes?|recharges?)|(?:recovery|recharge)\\s*:)\\s*(${recoveryAmount})\\s+charges?\\s+(${recoveryTime})$`, 'i');
        for (const clause of clauses) {
            // A recovery rule may follow descriptive prose in the same sentence.
            const candidates = [clause];
            if (capacityProse.test(clause)) {
                candidates.push(...clause.split(/(?:[,;]\s*(?:which|and)\s+|;\s*|\s+(?:which|and)\s+)(?=(?:it|they)\s)/i).slice(1));
            }
            // A coordinated recovery verb may share the capacity clause's subject.
            if (capacityProse.test(clause)) {
                const coordinated = clause.match(/\s+and\s+((?:regains?|recovers?|replenishes?|recharges?)\b.*)$/i);
                if (coordinated) candidates.push(`it ${coordinated[1]}`);
            }
            for (const candidate of candidates) {
                const match = candidate.match(recover);
                if (!match) continue;
                const amount = match[1].replace(/ (?:of (?:its|their) )?(?:expended|spent)$/i, '').toLowerCase();
                const formula = /^all\b/.test(amount) ? null : /d\d/.test(amount) ? amount.replace(/\s+/g, '').replace(/^d/, '1d') : String(asNumber(amount));
                for (const when of period(match[2])) result.recovery.push({ when, formula });
            }
        }
        result.recovery = [...new Map(result.recovery.map(r => [JSON.stringify(r), r])).values()];
        if (unique(result.recovery.map(r => r.when)).length !== result.recovery.length) {
            result.recovery = [];
            result.warnings.push('Conflicting charge recovery rules. Configure recovery manually.');
        }
        if (!result.recovery.length && /\b(?:regain|regains|recover|recovers|replenish|replenishes|recharge|recharges)\b[^.!?\n]*\bcharges?\b/i.test(text)) result.warnings.push('Charge recovery is not fully recognized. Review the description.');
        // Only fixed costs explicitly used to activate a power, not last-charge events or variable costs.
        const costPattern = new RegExp(`\\b(?:expend|spend|consume) (${count}) (?:of (?:its|the item's) )?charges?\\b`, 'gi');
        const variable = /\b(?:expend|spend|consume) (?:1|one) (?:to|through) (?:\d+|[a-z]+) charges?\b|\b(?:expend|spend|consume)\b[^.!?\n]{0,80}\b(?:or more|or fewer|up to|any number|additional|extra|at least|between|each|per)\b[^.!?\n]{0,50}\bcharges?\b|\b(?:expend|spend|consume)\b[^.!?\n]{0,40}\bcharges?\b[^.!?\n]{0,50}\b(?:for each|per additional|per level|of your choice)\b/i.test(text);
        if (!variable) result.costs = unique([...text.matchAll(costPattern)].map(m => asNumber(m[1]))).filter(n => positive(n) && n <= result.capacity);
        else {
            // A range beginning at one maps directly to native scaling (one extra charge per step).
            // Don't infer bounds from several competing powers or complex pricing rules.
            const variableClauses = clauses.filter(s => /\b(?:expend|spend|consume)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|up to|between|any number|some)\b/i.test(s) && /\bcharges?\b/i.test(s));
            const range = variableClauses.length === 1 && variableClauses[0].match(new RegExp(`\\b(?:expend|spend|consume) (?:(?:1|one) or more|up to (${count})|(?:1|one) (?:to|through) (${count})) (?:of its )?charges?\\b`, 'i'));
            if (range && !/\b(?:maximum|minimum|at least|no more|up to|per spell level|per level)\b/i.test(variableClauses[0].replace(range[0], '')) && !/\b(?:additional|extra) charges?\b/i.test(variableClauses[0])) {
                const max = range[1] || range[2] ? asNumber(range[1] || range[2]) : result.capacity;
                const extraBound = clauses.some(c => c !== variableClauses[0] && /\b(?:maximum of|no more than|at most|up to)\s+\d+\s+charges?\b/i.test(c) && !/\b(?:has|hold)\b/i.test(c));
                if (positive(max) && max <= result.capacity && (range[1] || range[2] || !extraBound)) {
                    result.costs = [1];
                    if (max > 1) result.variableMax = max;
                }
            }
            if (!result.costs.length) result.warnings.push('Variable charge cost: configure the amount for each power manually.');
        }
        if (limited.length) result.warnings.push('Separate frequency limits are not merged into the shared charge pool.');
        if (/\b(?:last|final) charge\b|\b(?:no|zero|0) charges? (?:remain|left)\b/i.test(text)) result.warnings.push('Last-charge consequences are not automated. Resolve them from the description.');
    } else if (limited.length === 1) {
        result.kind = 'limited';
        result.capacity = limited[0].max;
        result.recovery = limited[0].periods.map(when => ({ when, formula: null }));
        result.costs = [1];
    } else if (limited.length > 1) {
        result.ambiguous = true;
        result.warnings.push('Multiple frequency limits may belong to separate powers. Configure their uses individually.');
    } else if (/\b(?:has|have|holds?|can hold)\b[^.!?\n]{0,60}\bcharges?\b/i.test(text)) {
        result.ambiguous = true;
        result.warnings.push('Charge capacity is not recognized. Configure uses manually.');
    }
    const consumableKinds = ['potion', 'scroll', 'spell scroll', 'poison', 'oil', 'bomb', 'food'];
    if (!result.capacity && !result.ambiguous && consumableKinds.includes(item.kind) && !/\b(?:refill|replenish|reusable|not consumed)\b|\bregains?\b[^.!?\n]*\bdoses?\b/i.test(text)) {
        const doses = unique(clauses.flatMap(s => {
            const match = s.match(new RegExp(`^(?:doses\\s*:\\s*|(?:this|the) (?:potion|poison|oil|vial|bottle|container) contains )(${count})(?: doses?(?: of (?:this|the) (?:potion|poison|oil))?)?$`, 'i'));
            return match && (/^doses\s*:/i.test(s) || /\bdoses?\b/i.test(s)) ? [asNumber(match[1])].filter(positive) : [];
        }));
        if (doses.length === 1) {
            result.kind = 'doses';
            result.capacity = doses[0];
            result.costs = [1];
        }
    }
    // These are normal single-use consumables; ammunition is consumed by the weapon system.
    result.singleUse = !result.capacity && !result.ambiguous && consumableKinds.includes(item.kind)
        && !/\b(?:charges?|doses?|servings?|multiple uses|reusable|refill|replenish|not consumed)\b/i.test(text);
    if (result.singleUse) result.costs = [1];
    else if (!result.capacity && !result.ambiguous && consumableKinds.includes(item.kind)) result.warnings.push('Unclear consumable quantity or number of uses. Review consumption manually.');
    const activation = unique([...text.matchAll(/\b(?:as|use|using|takes?) (?:an?|one|your) (bonus action|action|reaction)\b/gi)].map(m => m[1].toLowerCase()));
    if (activation.length === 1 && result.costs.length === 1) result.activation = activation[0];
    return result;
}

// A heading delimits a power, not a particular kind of roll. Keep the original text.
const metadataHeading = /^(?:appearance|description|lore|history|flavor|flavour|attunement|charges?|recharge|recovery|destruction|curse|sentience|weight|price|cost|quantity|damage|base damage|additional damage|replacement damage|properties|weapon properties|mastery|weapon mastery|range|reach|armor class|ac|armor type|weapon type|category|strength|stealth|versatile|doses|activation)$/i;
const useDeclaration = /\b(?:as (?:an?|one) (?:bonus action|action|reaction),? (?:you|the wearer|the wielder) (?:can|may)|you (?:can|may) use (?:an?|one|your) (?:bonus action|action|reaction))\b/i;
const mechanicalText = /\b(?:you (?:can|may|must|gain|regain|recover|take|have|drink|consume|become)|(?:can|can't|cannot|must|may) (?:take|make|use|cast|move|attack|choose|expend|speak|activate)|saving throw|spell attack|hit points|(?:takes?|deals?) [^.!?\n]{0,40}damage|bonus actions?|reactions?|command word|expend\b|(?:advantage|disadvantage)\b)/i;

export function splitItemPowers(description) {
    const sections = [{ name: '', text: '' }];
    for (const raw of description.split(/\r?\n/)) {
        const line = raw.trim();
        const bold = line.match(/^(?:[-*•]\s+|\d+\.\s+)?\*\*\*?([^*\n]{1,80})\*\*\*?\s*([.:]?)\s*(.*)$/);
        const heading = line.match(/^#{1,6}\s+(.{1,80})$/);
        const plain = line.match(/^(?:[-•]\s+)?([A-Z][\w'’ -]{1,60})([.:])\s+(.+)$/);
        const titleCase = title => title.split(/\s+/).length <= 7 && title.split(/\s+/).every(word => /^(?:[A-Z0-9]|of$|the$|and$|a$|an$|to$|in$|for$|on$|with$)/.test(word));
        let name, text, stat = false;
        if (bold && (/[.:]$/.test(bold[1]) || bold[2] || !bold[3] || titleCase(bold[1]))) {
            [name, text] = [bold[1], bold[3]];
            stat = bold[1].endsWith(':') || bold[2] === ':';
        } else if (heading && titleCase(heading[1].replace(/[.:]$/, ''))) [name, text] = [heading[1], ''];
        else if (plain && titleCase(plain[1])) {
            [name, text] = [plain[1], plain[3]];
            stat = plain[2] === ':';
        }
        if (name) sections.push({ name: name.replace(/[.:]$/, '').trim(), text: text.trim(), stat });
        else if (line) {
            const previous = sections.at(-1);
            // In plain prose, only split clearly separate activations on new lines.
            if ((previous.stat && previous.text && metadataHeading.test(previous.name)) || (metadataHeading.test(previous.name) && useDeclaration.test(line)) || (!previous.name && useDeclaration.test(previous.text) && line.search(useDeclaration) === 0)) sections.push({ name: '', text: line });
            else previous.text += (previous.text ? '\n' : '') + line;
        }
    }
    return sections;
}

export function parseItemPowers(item) {
    const sections = splitItemPowers(item.description);
    const powers = [];
    for (const section of sections) {
        if (metadataHeading.test(section.name) || !mechanicalText.test(section.text)) continue;
        const text = section.text.replace(/\*\*|__|\*/g, '').replace(/[’‘]/g, "'");
        // Passive item-local weapon damage/bonuses are already handled by the native fields.
        if (item.kind === 'weapon' && !/\b(?:you (?:can|may)|as (?:an action|a bonus action|a reaction)|expend|command word)\b/i.test(text)
            && /\b(?:additional|extra)\b[^.!?]*\bdamage\b|\bbonus to attack and damage rolls\b/i.test(text)) continue;
        const activation = [...new Set([...text.matchAll(/\b(?:as|use|using|takes?|take|requires?) (?:an?|one|your|its) (bonus action|action|reaction)\b/gi)].map(m => m[1].toLowerCase()))];
        const trigger = text.match(/^(?:when|whenever|if)\b[^,\n]+(?=,)/i)?.[0]
            || text.match(/\b(?:when|whenever) (?:a|an|the|each) (?:creature|enemy|attacker) (?:comes|moves|enters|hits|misses|attacks|casts|takes)\b[^).!?,\n]*/i)?.[0];
        // A third-party event, attack reference, or persistent restriction is not an immediate roll.
        const deferred = !!trigger && !/^(?:when|whenever) you (?:drink|consume|use|activate|throw|apply|read)\b/i.test(trigger)
            || /\b(?:instead targets?|reflects? (?:the |a )?spell|can't take (?:bonus actions?|reactions?)|cannot take (?:bonus actions?|reactions?)|on a critical hit|(?:on|during) (?:each of )?(?:your|its|their) (?:subsequent|later) turns|at the (?:start|end) of (?:each|its|your|their) (?:of )?[^.!?]*turns?)\b/i.test(text);
        const save = /\b(?:make|attempt|succeed on|succeed at) (?:a |an )?(?:DC \d+ )?(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw\b/i.test(text);
        const attack = /\bmake (?:a |an )?(?:melee|ranged) spell attack\b/i.test(text);
        const check = /\b(?:make|attempt|succeed on) (?:a |an )?(?:DC \d+ )?(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?: \([^)]+\))? (?:ability )?check\b/i.test(text);
        const heal = /\b(?:regains?|restores?|gains?|receives?|recovers?|heals?)\b[^.!?\n]{0,80}\b(?:temporary )?hit points\b/i.test(text);
        const damage = /\b(?:takes?|deals?)\b[^.!?\n]{0,80}\b\d+(?:d\d+)?(?:\s*\+\s*\d+)?\s+\w+ damage\b/i.test(text);
        const cast = /\b(?:to cast|you (?:can|may) cast|allows? you to cast)\s+(?:the\s+)?([^.!?;:\n(]+?)(?=\s+spell\b|\s+from (?:it|this|the)\b|\s+at \d|\s+without\b|\s+using\b|\s*\(|[.!?;:\n]|$)/gi;
        const spells = [...text.matchAll(cast)].map(m => m[1].trim()).filter(n => !/^(?:a|an|any|one of|one|the following|spells?)\b/i.test(n));
        // Explicit named choices, with a charge cost next to each spell.
        const list = text.match(/\bcast\b[^.!?\n]*\b(?:following|one of)\b[^.!?\n]*:\s*([^.!?\n]+)/i);
        const listEntries = list?.[1].split(/[,;](?![^()]*\))/).map(entry => entry.trim().replace(/^(?:or|and)\s+/i, '').match(/^([A-Za-z][A-Za-z'’ -]{1,60})\s*\((\d+) charges?\)$/i));
        const choices = listEntries?.length && listEntries.every(Boolean) ? listEntries.map(m => ({ name: m[1].trim(), cost: Number(m[2]) })) : [];
        const independentUses = [...text.matchAll(new RegExp(useDeclaration.source, 'gi'))].length;
        const direct = [attack && 'attack', save && 'save', check && 'check', heal && 'heal', damage && 'damage'].filter(Boolean);
        const hasUse = activation.length || trigger || deferred || spells.length || choices.length || direct.length || /\b(?:you (?:can|may)|command word|expend|spend)\b/i.test(text);
        // Unnamed prose without a clear use remains description (passive effects are a later phase).
        if (!section.name && !hasUse) continue;
        if (!section.name && sections.some(s => s.name && !metadataHeading.test(s.name)) && !direct.length && !spells.length && !choices.length && /\b(?:following (?:powers|properties|abilities|spells)|one of the following)\b/i.test(text)) continue;
        // Metadata and introductory prose do not produce a generic activity just for listing a pool.
        if (!section.name && !direct.length && !spells.length && !choices.length && !activation.length && !trigger && !/\b(?:you (?:can|may)|command word)\b/i.test(text)) continue;
        const range = text.match(/\bwithin (\d+) (?:feet|foot|ft\.?)(?: of you| of yourself)?\b/i);
        powers.push({ name: section.name, text, activation: activation.length === 1 ? activation[0] : '', activationAmbiguous: activation.length > 1 || independentUses > 1, trigger, deferred,
            direct, spells, choices, range: range?.[1], chosenCreatures: /\bcreatures of your choice\b/i.test(text),
            castReference: /\b(?:to cast|you (?:can|may) cast|allows? you to cast)\b/i.test(text) });
    }
    return powers;
}
