import { vec3, vec4 } from 'gl-matrix';
import { Camera } from '../cameras/camera';
import { Renderer } from '../renderers/renderer';
import { BackGround, BackGroundResult } from './background';

const tempVec3 = vec3.create();

export interface ColorBackgroundParameters {
	/** Color. */
	color?: vec4;
	/** Red component. Ignored if color is provided. Default to 0. */
	r?: number;
	/** Green component. Ignored if color is provided. Default to 0. */
	g?: number;
	/** Blue component. Ignored if color is provided. Default to 0. */
	b?: number;
	/** Alpha component. Ignored if color is provided. Default to 1. */
	a?: number;
}

export class ColorBackground extends BackGround {
	#color: vec4 = vec4.fromValues(0, 0, 0, 1);

	constructor(params: ColorBackgroundParameters = {}) {
		super();

		this.#color = vec4.fromValues(params.r ?? 0, params.g ?? 0, params.b ?? 0, params.a ?? 1);

		if (params.color) {
			vec4.copy(this.#color, params.color);
		}
	}

	render(renderer: Renderer, camera: Camera): BackGroundResult {
		renderer.clearColor(this.#color);
		renderer.clear(true, false, false);
		return {
			clearColor: true,
			clearValue: { r: this.#color[0], g: this.#color[1], b: this.#color[2], a: this.#color[3], },
		}
	}

	setColor(color: vec4) {
		vec4.copy(this.#color, color);
	}

	getColor(out: vec4 = vec4.create()) {
		vec4.copy(out, this.#color);
	}

	override dispose() {
	}

	override is(s: string): boolean {
		if (s == 'ColorBackground') {
			return true;
		} else {
			return super.is(s);
		}
	}
}
