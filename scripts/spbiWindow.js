import {
    spbiParser
} from "./spbiParser.js";
import {
    spbiConfig
} from "./spbiConfig.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class spbiWindow extends HandlebarsApplicationMixin(ApplicationV2) {

    static DEFAULT_OPTIONS = {
        id: "spbi-window",
        classes: ["spbi-window"],
        position: { width: 800, height: 600 },
        window: { title: "5e Spellblock Importer", resizable: true },
        actions: { import: spbiWindow.importContent }
    };

    static PARTS = {
        content: { template: "modules/5e-spellblock-importer/templates/spbiWindow.html" }
    };

    static sbiInputWindowInstance = null;

    static async renderWindow() {
        const existing = spbiWindow.sbiInputWindowInstance;
        if (existing?.rendered) {
            await existing.maximize();
            existing.bringToFront();
            return existing;
        }
        if (existing) return existing;
        const instance = new spbiWindow();
        spbiWindow.sbiInputWindowInstance = instance;
        try {
            return await instance.render({ force: true });
        } catch (error) {
            spbiWindow.sbiInputWindowInstance = null;
            throw error;
        }
    }

    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        context.folders = game.folders.filter(folder => folder.type === "Item").map(folder => ({
            id: folder.id,
            name: folder.name
        }));
        context.content = this.element?.querySelector("#spbi-input")?.value ?? "";
        context.folder = this.element?.querySelector("#spbi-import-select")?.value ?? "";
        context.itemType = this.element?.querySelector("#spbi-import-type")?.value ?? "spell";
        if (!this.rendered && spbiConfig.options.debug) {
            context.content = `Acid Wind	

            1st-level Evocation 
            Casting Time 	1 action
            Range 	Self
            Components 	V S M (a Dried Lemon Peel)
            Duration 	Instantaneous
            
            You call forth a breeze full of stinging acid droplets from your outstretched hand. Each creature in a 15-foot cube originating from you must make a Constitution saving throw. On a failed save, a creature takes 2d6 acid damage and is blinded until the end of your next turn. On a successful save, the creature takes half as much damage and isn’t blinded.
            
            At Higher Levels: For each spell slot used higher than 1st level, the damage increases by 1d6.
            `;
        }
        return context;
    }

    _onRender(context, options) {
        super._onRender(context, options);
        this.element.querySelector("#spbi-import-select").value = context.folders.some(folder => folder.id === context.folder) ? context.folder : "";
        this.element.querySelector("#spbi-import-type").value = context.itemType;
    }

    _onClose(options) {
        super._onClose(options);
        if (spbiWindow.sbiInputWindowInstance === this) spbiWindow.sbiInputWindowInstance = null;
    }

    static async importContent(event, target) {
        if (target.disabled) return;
        const content = this.element.querySelector("#spbi-input").value;
        const selectedFolderId = this.element.querySelector("#spbi-import-select").value || null;
        const selectedType = this.element.querySelector("#spbi-import-type").value;
        target.disabled = true;
        try {
            await spbiParser.parseInput(content, selectedFolderId, selectedType);
        } catch (error) {
            if (spbiConfig.options.debug) throw error;
            ui.notifications.error("5E SPELLBLOCK IMPORTER: An error has occured. Please report it using the module link so it can get fixed.");
        } finally {
            target.disabled = false;
        }
    }
}
