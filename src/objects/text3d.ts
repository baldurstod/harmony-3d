import { JSONObject } from 'harmony-types';
import { HarmonyMenuItemsDict } from 'harmony-ui';
import { registerEntity } from '../entities/entities';
import { ExtrudeGeometry } from '../geometry/extrudegeometry';
import { FontManager } from '../managers/fontmanager';
import { MeshBasicMaterial } from '../materials/meshbasicmaterial';
import { DEG_TO_RAD } from '../math/constants';
import { Interaction } from '../utils/interaction';
import { Mesh, MeshParameters } from './mesh';

export type Text3DParameters = MeshParameters & {
	text?: string,
	size?: number,
	depth?: number,
	font?: string,
	style?: string,
};

export class Text3D extends Mesh {
	isText3D = true;
	static defaultFont = 'arial';
	static defaultStyle = 'normal';
	#text: string;
	#size: number;
	#depth: number;
	#font: string;
	#style: string;

	constructor(params: Text3DParameters = {}) {
		params.geometry = new ExtrudeGeometry();
		params.material = params.material ?? new MeshBasicMaterial();
		super(params);
		this.#text = params.text ?? '';
		this.#size = params.size ?? 100;
		this.#depth = params.depth ?? 10;
		this.#font = params.font ?? Text3D.defaultFont;
		this.#style = params.style ?? Text3D.defaultStyle;

		void this.#updateGeometry();
		this.rotateX(90 * DEG_TO_RAD);

		this.setParameters(params);
	}

	set text(text: string) {
		this.#text = text;
		void this.#updateGeometry();
	}

	set size(size: number) {
		this.#size = size;
		void this.#updateGeometry();
	}

	set depth(depth: number) {
		this.#depth = depth;
		void this.#updateGeometry();
	}

	set font(font: string) {
		this.#font = font;
		void this.#updateGeometry();
	}

	set style(style: string) {
		this.#style = style;
		void this.#updateGeometry();
	}

	async #updateGeometry(): Promise<void> {
		const font = await FontManager.getFont(this.#font);
		if (font) {
			const shapes = font.generateShapes(this.#text, this.#size);

			(this.getGeometry() as ExtrudeGeometry).createGeometry(shapes, { depth: this.#depth, bevelThickness: 2, bevelSize: 0.5 });
		}
	}

	toJSON(): JSONObject {
		const json = super.toJSON();
		json.text = this.#text;
		json.size = this.#size;
		json.depth = this.#depth;
		json.font = this.#font;
		json.style = this.#style;
		return json;
	}

	// eslint-disable-next-line @typescript-eslint/require-await
	static override async constructFromJSON(/*json: JSONObject, entities: Map<string, Entity | Material>, loadedPromise: Promise<void>*/): Promise<Text3D | null> {
		return new Text3D({});// TODO: add params
	}

	fromJSON(json: JSONObject): void {
		super.fromJSON(json);
		this.#text = json.text as string;
		this.#size = json.size as number;
		this.#depth = json.depth as number;
		this.#font = json.font as string ?? Text3D.defaultFont;
		this.#style = json.style as string ?? Text3D.defaultStyle;
	}

	override buildContextMenu(): HarmonyMenuItemsDict {
		return Object.assign(super.buildContextMenu(), {
			Text3D_1: null,
			text: { i18n: '#text', f: () => { const text = prompt('Text', this.#text); this.text = text ?? ''; } },
			font: {
				i18n: '#font', f: async () => {
					const fontList = await FontManager.getFontList();
					const fontList2 = new Set<string>();
					for (const [fontName, font] of fontList) {
						for (const style of font) {
							fontList2.add(`${fontName}, ${style}`);
						}
					}
					const font = (await Interaction.getString(0, 0, fontList2)).split(',');
					if (font) {
						this.#font = font[0]!;
						this.#style = font[1]!;
						void this.#updateGeometry();
					}
				}
			},
			font_size: { i18n: '#font_size', f: () => { const size = prompt('Size', String(this.#size)); this.size = Number(size); } },
			font_depth: { i18n: '#font_depth', f: () => { const depth = prompt('Depth', String(this.#depth)); this.depth = Number(depth); } }
		});
	}

	static override getEntityName(): string {
		return 'Text3D';
	}
}
registerEntity(Text3D);
