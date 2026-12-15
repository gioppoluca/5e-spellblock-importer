![](https://img.shields.io/badge/Foundry-v12-informational)![](https://img.shields.io/badge/Foundry-v13-informational)![](https://img.shields.io/badge/Foundry-v14-informational)
![Latest Release Download Count](https://img.shields.io/github/downloads/gioppoluca/5e-spellblock-importer/latest/module.zip)
![Total Download Count](https://img.shields.io/github/downloads/gioppoluca/5e-spellblock-importer/total?color=d1b124&label=Total%20Download)
![Forge Installs](https://img.shields.io/badge/dynamic/json?label=Forge%20Installs&query=package.installs&suffix=%25&url=https%3A%2F%2Fforge-vtt.com%2Fapi%2Fbazaar%2Fpackage%2F5e-spellblock-importer&colorB=4aa94a)

# 5e Spellblock Importer

Bring homebrew spells and items into your D&D 5e world without filling in every field by hand. Copy a spell or item block from your notes, a PDF or another source, paste it into the importer, and create an editable Foundry Item ready for review.

## Compatibility

**Version 1.14.1 is the last release supporting Foundry VTT v11.** From the following release onward, Foundry VTT v12 is the minimum supported version. If you are still using v11, keep version 1.14.0 (available from the [release archive](https://github.com/gioppoluca/5e-spellblock-importer/releases)).

| Feature | Foundry v12 | Foundry v13 | Foundry v14 |
| --- | :---: | :---: | :---: |
| Spell and item import | Yes | Yes | Yes |
| Updated import window | Yes | Yes | Yes |
| Automatic spell Activities and Active Effects (requires dnd5e 6.x) | — | — | Yes |
| Advanced item import, charges, Activities and Active Effects (requires dnd5e 6.x) | — | — | Yes |
| Optional DAE and Midi-QOL automation (requires dnd5e 6.x) | — | — | Yes |

Foundry v10 and v11 are no longer supported by new releases. DAE and Midi-QOL are optional; neither is required to import spells or items.

## Installation

In Foundry's **Add-on Modules** screen, select **Install Module** and search for **5e Spellblock Importer**. Install it, then enable it in your D&D 5e world's **Manage Modules** window.

## Importing spells and items

You will find the **Import Spell/Item** button at the bottom of the **Items** directory.

![Import Button](doc/item-button.png)

1. Click the button to open the import window.
2. Paste the complete spell or item description into the text area. The name must be the first line of the block.
3. Choose **Spell** or **Item** and, optionally, a destination folder.
4. Click **Import**. Open the new entry in the Items directory to review or customize it.

![Import Dialog](doc/import-dialog.png)

You can resize the import window and edit the pasted text before importing. Import one spell or item at a time.

### Example spell

Use the usual D&D spell format. Plain text and common Markdown spell formatting are supported; exact indentation is not required.

```text
Fire Bolt
Evocation Cantrip
Casting Time: 1 action
Range: 120 feet
Components: V, S
Duration: Instantaneous
Classes: Sorcerer, Wizard

Make a ranged spell attack against the target. On a hit, the target takes 1d10 fire damage.

At Higher Levels: The damage increases by 1d10 at 5th, 11th, and 17th level.
```

![Import Dialog with spell](doc/import-dialog-spell.png)

![Imported Spell](doc/imported-spell.png)

When a spell includes a list of classes, the importer also updates a journal named `imported-spells`, with a page for each class and links to the imported spells.

### Example magic item

Use the item name on the first line and its type, rarity and attunement requirements on the next line. For items with several powers, give each power its own heading and paragraph. This helps the importer associate each power with its own activation, cost and effects.

```markdown
## Ring of Arcane Defense

*Ring, rare (requires attunement)*

This ring has 4 charges and regains all expended charges daily at dawn.

**Protection.** As a bonus action, you can expend 1 charge to gain a +2 bonus to AC for 1 minute.

**Escape.** As an action, you can expend 2 charges to teleport up to 30 feet.
```

On Foundry v14 with dnd5e 6.x, the importer can recognize the shared charge pool and create separate Activities for these powers. The Protection power can include a temporary Active Effect, while Escape can use the native Teleport Activity when available.

For weapons whose subtype matches an existing SRD weapon, the importer can reuse its base attributes. You can edit the imported item afterwards.

## Automatic spell Activities and Active Effects

On **Foundry v14 with the D&D 5e system 6.x**, the importer also interprets the mechanics in spell descriptions and attempts to configure the spell for use at the table.

Depending on the wording of the spell, this can include:

- Spell attacks, saving throws, damage, healing, ability checks and utility Activities.
- Damage types, damage on successful saves and scaling for cantrips and higher-level spell slots.
- Targets and areas of effect, including cones, spheres, lines and cylinders.
- Separate Activities for secondary or delayed effects, with no additional slot consumption where appropriate.
- Active Effects for standard conditions such as Restrained, Blinded or Poisoned, as well as common bonuses, penalties, resistances, movement and skill modifiers.
- Effect durations, including expiry at the start or end of a creature's turn.

For example, a spell that deals damage and restrains a creature on a failed saving throw can have both the damage and the Restrained effect configured on its Saving Throw Activity. A spell with delayed damage can instead have a separate Activity to resolve that damage when its stated condition occurs.

## Advanced magic item import

On **Foundry v14 with dnd5e 6.x**, the importer also attempts to turn item descriptions into usable equipment and magic items. Earlier supported Foundry versions retain the original item import functionality.

Depending on the wording and type of item, it can configure:

- Item type, rarity, attunement requirements, weight, price and quantity.
- Base weapons, armor and shields from the compendium appropriate to your world's 2014 or 2024 rules, including existing weapon properties and mastery where available.
- Native weapon and armor bonuses, additional damage and other equipment properties.
- Shared charges, limited uses, recovery at dawn or dusk or after rests, and consumption of potions and other consumables.
- Separate named Activities for item powers, with their own action, bonus action or reaction cost and resource consumption. Supported powers can include attacks, saving throws, healing, damage, checks and teleportation.
- Casting Activities linked to spells found in the appropriate official spell compendium, with item charge consumption rather than spell slot consumption where recognized.
- Passive Active Effects for equipment, temporary effects linked to Activities, and selected weapon powers that can be toggled on and off.

The importer does not automatically equip or attune items. Passive effects follow the system's normal equipment and attunement rules. Class-specific attunement restrictions remain in the description for you to check. If a base weapon or armor is ambiguous, or a spell cannot be found, you may need to complete the configuration manually.

Complex powers may appear as Utility Activities containing instructions rather than automatic rolls. For instance, a reaction that reflects an enemy's spell or a teleport that returns you to your original position at the end of a turn may still require manual resolution.

## Optional automation

The importer uses native D&D 5e features whenever possible. If compatible versions of **Dynamic Active Effects (DAE)** and **Midi-QOL** are enabled, selected effects can also expire automatically after events such as an attack, damage taken or a specific skill check.

For supported item powers, compatible versions of both modules can also automate periodic damage or healing and repeated saving throws with a fixed DC, including removal of an effect on a successful save.

Without these modules, spells and items remain usable with native Activities and Active Effects. Separate Activities are available for recognized periodic effects that require manual resolution. Avoid using them a second time if Midi-QOL has already resolved the effect automatically.

Automatic detection of voluntary movement or a provoked opportunity attack, complex proximity effects, spell reflection and automatic return teleportation are not currently supported.

## Review before play

Spell descriptions can express the same rule in many different ways, especially in homebrew content. The importer recognizes common patterns, but it cannot interpret every possible mechanic. Always check the generated Activities, damage, scaling, targets and effects before using an imported spell in play. Applying effects to targets, resolving additional attacks or ending concentration may still require manual intervention.

For items, also check the base equipment, attack and armor bonuses, charge pool and recovery, each power's consumption and activation, linked spells, and whether effects apply to the wearer or a target. Check any import warnings before using the item in play.

If a spell or item is not imported correctly, you can adjust it in Foundry or edit its source text and import it again. Reimporting does not update copies already on character sheets; replace those copies if needed. When reporting an issue, please include the original spell or item block and your Foundry and D&D 5e versions, so the problem can be reproduced.

## Acknoledments
Thanks to [ArcaneRoboBrain](https://foundryvtt.com/community/arcanerobobrain) for the creation of [5e Statblock importer](https://foundryvtt.com/packages/5e-statblock-importer) from which module i've taken code and inspiration.

## Support
Please open issues on this repo for any problems that you can have using this module.

If you want to support this work 
<a href="https://www.buymeacoffee.com/lucagioppo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" style="height: 60px !important;width: 217px !important;" ></a>
