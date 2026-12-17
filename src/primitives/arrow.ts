import { JSONObject } from 'harmony-types';
import { HarmonyMenuItemsDict } from 'harmony-ui';
import { Entity, EntityParameters } from '../entities/entity';
import { JSONLoader } from '../importers/jsonloader';
import { Material } from '../materials/material';
import { MeshBasicMaterial } from '../materials/meshbasicmaterial';
import { Cone } from './cone';
import { Cylinder } from './cylinder';

export type ArrowParameters = EntityParameters & {
	/** Radius of the arrow. Default to 1. */
	radius?: number,
	/** Length of the arrow, tip not included. Default to 7. */
	length?: number,
	/** Length of the tip. Default to 3. */
	tipLength?: number,
	/** Radius of the tip. Default to 2 * arrow radius. */
	tipRadius?: number,
	segments?: number,
	material?: Material,
};

export class Arrow extends Entity {
	isArrow = true as const;
	#radius: number;
	#length: number;
	#tipRadius: number;
	#tipLength: number;
	#segments: number;
	#material: Material;
	#cyl: Cylinder;
	#cone: Cone;

	constructor(params?: ArrowParameters) {
		super(params);

		this.#radius = params?.radius ?? 1;
		this.#length = params?.length ?? 7;
		this.#tipRadius = params?.tipRadius ?? 2 * this.#radius;
		this.#tipLength = params?.tipLength ?? 3;
		this.#segments = params?.segments ?? 24;
		this.#material = params?.material ?? new MeshBasicMaterial();

		this.#cyl = new Cylinder({ radius: this.#radius, height: this.#length, segments: this.#segments, material: this.#material, position: [0, 0, this.#length / 2], parent: this, hideInExplorer: true });
		this.#cone = new Cone({ radius: this.#tipRadius, height: this.#tipLength, segments: this.#segments, material: this.#material, position: [0, 0, this.#length / 2], parent: this.#cyl, hideInExplorer: true });
	}

	setRadius(radius: number): void {
		this.#radius = radius;
		this.#cyl.setRadius(radius);
	}

	setLength(length: number): void {
		this.#length = length;
		this.#cyl.setHeight(length);
		this.#cyl.setPosition([0, 0, length / 2]);
		this.#cone.setPosition([0, 0, length / 2]);
	}

	setTipRadius(radius: number): void {
		this.#tipRadius = radius;
		this.#cone.setRadius(radius);
	}

	setTipLength(length: number): void {
		this.#length = length;
		this.#cone.setHeight(length);
	}

	setSegments(segments: number): void {
		this.#segments = segments;
		this.#cyl.setSegments(segments);
		this.#cone.setSegments(segments);
	}

	override buildContextMenu(): HarmonyMenuItemsDict {
		return Object.assign(super.buildContextMenu(), {
			arrow_1: null,
			radius: { i18n: '#radius', f: () => { const radius = prompt('Radius', String(this.#radius)); if (radius) { this.setRadius(Number(radius)); } } },
			length: { i18n: '#length', f: () => { const length = prompt('Length', String(this.#length)); if (length) { this.setLength(Number(length)); } } },
			tip_radius: { i18n: '#tip_radius', f: () => { const radius = prompt('Tip radius', String(this.#tipRadius)); if (radius) { this.setTipRadius(Number(radius)); } } },
			tip_length: { i18n: '#tip_length', f: () => { const length = prompt('Tip length', String(this.#tipLength)); if (length) { this.setTipLength(Number(length)); } } },
			segments: { i18n: '#segments', f: () => { const segments = prompt('Segments', String(this.#segments)); if (segments) { this.setSegments(Number(segments)); } } },
		});
	}

	toJSON(): JSONObject {
		const json = super.toJSON();
		json.radius = this.#radius;
		json.length = this.#length;
		json.tip_radius = this.#tipRadius;
		json.tip_length = this.#tipLength;
		json.segments = this.#segments;
		json.material = this.#material.toJSON();
		return json;
	}

	static override async constructFromJSON(json: JSONObject, entities: Map<string, Entity | Material>, loadedPromise: Promise<void>): Promise<Arrow | null> {
		const material = await JSONLoader.loadEntity(json.material as JSONObject, entities, loadedPromise) as (Material | null) ?? undefined;
		return new Arrow({ radius: json.radius as number, length: json.length as number, tipRadius: json.tip_radius as number, tipLength: json.tip_length as number, material, segments: json.segments as number });
	}

	static override getEntityName(): string {
		return 'Arrow';
	}
}
