![](https://img.shields.io/badge/Foundry-v12-informational)![](https://img.shields.io/badge/Foundry-v13-informational)![](https://img.shields.io/badge/Foundry-v14-informational)
![Latest Release Download Count](https://img.shields.io/github/downloads/gioppoluca/5e-spellblock-importer/latest/module.zip)
![Total Download Count](https://img.shields.io/github/downloads/gioppoluca/5e-spellblock-importer/total?color=d1b124&label=Total%20Download)
![Forge Installs](https://img.shields.io/badge/dynamic/json?label=Forge%20Installs&query=package.installs&suffix=%25&url=https%3A%2F%2Fforge-vtt.com%2Fapi%2Fbazaar%2Fpackage%2F5e-spellblock-importer&colorB=4aa94a)

# 5e Spellblock Importer

Bring homebrew spells and items into your D&D 5e world without filling in every field by hand. Copy a spell or item block from your notes, a PDF or another source, paste it into the importer, and create an editable Foundry Item ready for review.

## Compatibility

**Version 1.14.0 is the last release supporting Foundry VTT v11.** From the following release onward, Foundry VTT v12 is the minimum supported version. If you are still using v11, keep version 1.14.0 (available from the [release archive](https://github.com/gioppoluca/5e-spellblock-importer/releases)).

| Feature | Foundry v12 | Foundry v13 | Foundry v14 |
| --- | :---: | :---: | :---: |
| Spell and item import | Yes | Yes | Yes |
| Updated import window | Yes | Yes | Yes |
| Automatic spell Activities and Active Effects (requires dnd5e 6.x) | — | — | Yes |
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

For weapons whose subtype matches an existing SRD weapon, the importer can reuse its base attributes, saving you from entering the weapon data from scratch. You can edit the imported item afterwards.

## Automatic Activities and Active Effects

On **Foundry v14 with the D&D 5e system 6.x**, the importer also interprets the mechanics in spell descriptions and attempts to configure the spell for use at the table.

Depending on the wording of the spell, this can include:

- Spell attacks, saving throws, damage, healing, ability checks and utility Activities.
- Damage types, damage on successful saves and scaling for cantrips and higher-level spell slots.
- Targets and areas of effect, including cones, spheres, lines and cylinders.
- Separate Activities for secondary or delayed effects, with no additional slot consumption where appropriate.
- Active Effects for standard conditions such as Restrained, Blinded or Poisoned, as well as common bonuses, penalties, resistances, movement and skill modifiers.
- Effect durations, including expiry at the start or end of a creature's turn.

For example, a spell that deals damage and restrains a creature on a failed saving throw can have both the damage and the Restrained effect configured on its Saving Throw Activity. A spell with delayed damage can instead have a separate Activity to resolve that damage when its stated condition occurs.

### Optional automation

The importer uses native D&D 5e features whenever possible. If compatible versions of **Dynamic Active Effects (DAE)** and **Midi-QOL** are enabled, selected effects can also expire automatically after events such as an attack, damage taken or a specific skill check.

Without these modules, the spell remains usable with native Activities and Active Effects. Some event-based effects must be resolved or removed manually. Automatic detection of voluntary movement or a provoked opportunity attack is not currently supported.

### Review before play

Spell descriptions can express the same rule in many different ways, especially in homebrew content. The importer recognizes common patterns, but it cannot interpret every possible mechanic. Always check the generated Activities, damage, scaling, targets and effects before using an imported spell in play. Applying effects to targets, resolving additional attacks or ending concentration may still require manual intervention.

If a spell is not imported correctly, you can adjust it in Foundry or edit its source text and import it again. When reporting an issue, please include the original spell or item block and your Foundry and D&D 5e versions, so the problem can be reproduced.

## Acknoledments
Thanks to [ArcaneRoboBrain](https://foundryvtt.com/community/arcanerobobrain) for the creation of [5e Statblock importer](https://foundryvtt.com/packages/5e-statblock-importer) from which module i've taken code and inspiration.

## Support
Please open issues on this repo for any problems that you can have using this module.

If you want to support this work 
<a href="https://www.buymeacoffee.com/lucagioppo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" style="height: 60px !important;width: 217px !important;" ></a>
