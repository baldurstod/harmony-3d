import { HarmonyMenuItemsDict } from 'harmony-ui';
import { registerEntity } from '../entities/entities';
import { Material } from '../materials/material';
import { MeshBasicMaterial } from '../materials/meshbasicmaterial';
import { Mesh, MeshParameters } from '../objects/mesh';
import { ConeBufferGeometry } from './geometries/conebuffergeometry';

export type ConeParameters = MeshParameters & {
	radius?: number,
	height?: number,
	segments?: number,
	hasCap?: boolean,
	material?: Material,
};

export class Cone extends Mesh {
	#radius: number;
	#height: number;
	#segments: number;
	#hasCap: boolean;

	constructor(params: ConeParameters = {}) {
		params.geometry = new ConeBufferGeometry();
		params.material = params.material ?? new MeshBasicMaterial();
		super(params);
		super.setParameters(params);
		this.#radius = params.radius ?? 1;
		this.#height = params.height ?? 1;
		this.#segments = params.segments ?? 24;
		this.#hasCap = params.hasCap ?? true;
		this.#updateGeometry();
	}

	setHeight(height: number): void {
		this.#height = height;
		this.#updateGeometry();
	}

	setRadius(radius: number): void {
		this.#radius = radius;
		this.#updateGeometry();
	}

	setSegments(segments: number): void {
		this.#segments = segments;
		this.#updateGeometry();
	}

	#updateGeometry(): void {
		(this.getGeometry() as ConeBufferGeometry).updateGeometry(this.#radius, this.#height, this.#segments, this.#hasCap);
	}

	override buildContextMenu(): HarmonyMenuItemsDict {
		return Object.assign(super.buildContextMenu(), {
			Cone_1: null,
			radius: { i18n: '#radius', f: () => { const radius = prompt('Radius', String(this.#radius)); if (radius) { this.setRadius(Number(radius)) } } },
			height: { i18n: '#height', f: () => { const height = prompt('Height', String(this.#height)); if (height) { this.setHeight(Number(height)) } } },
			segments: { i18n: '#segments', f: () => { const segments = prompt('Segments', String(this.#segments)); if (segments) { this.setSegments(Number(segments)) } } },
		});
	}

	static override getEntityName(): string {
		return 'Cone';
	}
}
registerEntity(Cone);
