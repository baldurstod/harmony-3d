import { ReadonlyVec4, vec2, vec4 } from 'gl-matrix';
import { saveFile, ShortcutHandler } from 'harmony-browser-utils';
import { createElement } from 'harmony-ui';
import { DEBUG, DISABLE_WEBGL2, ENABLE_GET_ERROR, MEASURE_PERFORMANCE, TESTING, USE_STATS, VERBOSE } from '../buildoptions';
import { Camera } from '../cameras/camera';
import { Composer } from '../composer/composer';
import { MAX_HARDWARE_BONES, RECORDER_DEFAULT_FILENAME, RECORDER_MIME_TYPE } from '../constants';
import { Entity } from '../entities/entity';
import { pickList } from '../entities/picklist';
import { InternalRenderContext, RenderContext } from '../interfaces/rendercontext';
import { Material } from '../materials/material';
import { isNumeric } from '../math/functions';
import { setClipSpaceWebGPU } from '../math/ortho';
import { Mesh } from '../objects/mesh';
import { ForwardRenderer } from '../renderers/forwardrenderer';
import { Renderer } from '../renderers/renderer';
import { Scene } from '../scenes/scene';
import { RenderTarget } from '../textures/rendertarget';
import { setTextureFactoryContext } from '../textures/texturefactory';
import { WebGLAnyRenderingContext } from '../types';
import { WebGLStats } from '../utils/webglstats';
import { GL_COLOR_BUFFER_BIT, GL_CULL_FACE, GL_DEPTH_BUFFER_BIT, GL_FRAMEBUFFER, GL_RGBA, GL_SCISSOR_TEST, GL_STENCIL_BUFFER_BIT, GL_UNSIGNED_BYTE } from '../webgl/constants';
import { WebGLRenderingState } from '../webgl/renderingstate';
import { WebGLShaderSource } from '../webgl/shadersource';
import { WebGPURenderer } from '../webgpu/webgpurenderer';
import { setGraphics } from './graphics2';
import { GraphicsEvents } from './graphicsevents';
import { Viewport } from './viewport';
import { WebGPUInternal } from './webgpuinternal';

const FULL_PATATE = false;

const VEC4_ALL_1 = vec4.fromValues(1.0, 1.0, 1.0, 1.0);

export enum ShaderPrecision {
	Low = 0,
	Medium,
	High,
}

export enum ShaderQuality {
	Low = 0,
	Medium,
	High,
}

export enum ShaderDebugMode {
	None = 0,
}

/** Context type for the canvas. */
export type ContextType =
	/** WebGl context. Will try to get a WebGL2 context and if it fails, a WebGL context v1. */
	'webgl'
	/** Same as webgl */
	| 'webgl2'
	/** WebGPU context. */
	| 'webgpu'
	;

export type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
export type RequiredBy<T, K extends keyof T> = Omit<T, K> & Required<Pick<T, K>>;

type GPUConfiguration = PartialBy<GPUCanvasConfiguration, 'device' | 'format'>;

type WebGPUAttributes = {
	/** Configuration passed to GPUCanvasContext.configure(). If device and format are not set, the engine will fill the values. */
	configuration: GPUConfiguration;

	/**
	 * Features passed to requestDevice()
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice#requiredfeatures
	 * */
	requiredFeatures?: GPUFeatureName[];

	/**
	 * Limits passed to requestDevice()
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice#requiredlimits
	 * */
	requiredLimits?: Record<string, GPUSize64 | undefined>;
};

export interface GraphicsInitOptions {
	/**
	 * The canvas to render into. Method getContext() must not have been called on the canvas.
	 * If no canvas is provided, one will be created.
	 * If useOffscreenCanvas is true, the canvas will be ignored.
	*/
	canvas?: HTMLCanvasElement,
	/** Render using an OffscreenCanvas. Allow rendering to several canvas on a page. Default to false. */
	useOffscreenCanvas?: boolean,
	/** Auto resize the canvas to fit its parent. Default to false. */
	autoResize?: boolean,
	/** Canvas type. Defaults to WebGL */
	type?: ContextType;

	/** WebGL attributes passed to getContext() */
	webGL?: WebGLContextAttributes
	/** WebGPU attributes if type is WebGPU */
	webGPU?: WebGPUAttributes;
}

export interface AddCanvasOptions {
	/** Canvas name. */
	name: string;
	/** The HTMLCanvasElement that will be used. One will be created if not provided. */
	canvas?: HTMLCanvasElement;
	/** Set the canvas state to enabled. A disabled canvas will not be rendered. Default to true. */
	enabled?: boolean;
	/** Auto resize the canvas to fit its parent. Default to false. */
	autoResize?: boolean;
	/** Add a single scene to the canvas. A scene can be part of several canvases. If views or layouts are provided, this property will be ignored. */
	scene?: Scene;
	/** Add several views to the canvas. If layouts is provided, this property will be ignored. */
	views?: CanvasView[];
	/** Add several groups to the canvas. */
	layouts?: CanvasLayout[];
	/** The layout to render */
	useLayout?: string;
	/** Canvas width. Ignored if autoResize is set to true or a width parameter is passed to renderMultiCanvas() */
	width?: number;
	/** Canvas height. Ignored if autoResize is set to true or a height parameter is passed to renderMultiCanvas() */
	height?: number;
}

export interface ExportCanvasToBlobOptions {
	/** The top coordinate of the area to export. Default to 0. */
	top?: number;
	/** The left coordinate of the area to export. Default to 0. */
	left?: number;
	/** The width of the area to export. Default to the canvas width. */
	width?: number;
	/** The height of the area to export. Default to the canvas height. */
	height?: number;
	/**
	 * Image format. Deafault to image/png
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob
	 */
	type?: string;
	/**
	 * A Number between 0 and 1 indicating the image quality.
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob
	 */
	quality?: number;
}

export interface ExportCanvasToVideoOptions {
	/** The top coordinate of the area to export. Default to 0. */
	top?: number;
	/** The left coordinate of the area to export. Default to 0. */
	left?: number;
	/** The width of the area to export. Default to the canvas width. */
	width?: number;
	/** The height of the area to export. Default to the canvas height. */
	height?: number;
	/** The rate of capture of each frame. Default to the rendering rate. */
	frameRate?: number;
	/** The stream bitrate. */
	bitsPerSecond?: number;
	/**
	 * Mime type of the video. If an array is supplied, the first mime type supported
	 * by the browser will be used. If no mime type is provided or the browser doesn't support any
	 * mime type, a default mime type will be used.
	 */
	mimeType?: string | string[];

}

/**
 * Definition of a scene layout
 * initCanvas must be called with useOffscreenCanvas = true to take effect
 */
export class CanvasLayout {
	/** Layout name.  */
	readonly name: string;
	/** List of views */
	readonly views = new Map<string, CanvasView>;

	constructor(name: string, views?: CanvasView[]) {
		this.name = name;
		if (views) {
			for (const view of views) {
				this.addView(view);
			}
		}
	}

	addView(view: CanvasView): void {
		this.views.set(view.name, view);
	}

	removeView(name: string): void {
		this.views.delete(name);
	}
}

/**
 * Definition of a single scene part of a layout.
 * initCanvas must be called with useOffscreenCanvas = true to take effect
 */
export class CanvasView {
	/** View name.  */
	readonly name: string;
	/** Rendered scene. Ignored if composer exist and is enabled */
	scene?: Scene;
	/** Camera. If none provided, scene activeCamera will be used. */
	camera?: Camera;
	/** Viewport. If none provided, The whole canvas will be used. */
	viewport?: Viewport;
	/** Render a composer instead of a scene. */
	composer?: Composer;
	/** Enable rendering. Default to true. */
	enabled?: boolean;
	/** View layer. Higher values are in front of others. Default to 0. */
	layer?: number;
	/** Clear color buffer before rendering. Default to false. */
	clearColor?: boolean;
	/** Clear depth buffer before rendering. Default to false. */
	clearDepth?: boolean;
	/** Clear stencil buffer before rendering. Default to false. */
	clearStencil?: boolean;
	/** Render additional object into this view */
	additionalObjects?: Set<Entity>;

	constructor(params: {
		/** View name.  */
		name: string,
		/** Rendered scene. Ignored if composer exist and is enabled */
		scene?: Scene,
		/** Camera. If none provided, scene activeCamera will be used. */
		camera?: Camera,
		/** Viewport. If none provided, The whole canvas will be used. */
		viewport?: Viewport,
		/** Render a composer instead of a scene. */
		composer?: Composer,
		/** Enable rendering. Default to true. */
		enabled?: boolean,
		/** View layer. Higher values are in front of others. Default to 0. */
		layer?: number,
		/** Clear color buffer before rendering. Default to false. */
		clearColor?: boolean,
		/** Clear depth buffer before rendering. Default to false. */
		clearDepth?: boolean,
		/** Clear stencil buffer before rendering. Default to false. */
		clearStencil?: boolean,
		/** Render additional object into this view */
		additionalObjects?: Set<Entity>;
	}) {
		this.name = params.name;
		this.scene = params.scene;
		this.camera = params.camera;
		this.viewport = params.viewport;
		this.composer = params.composer;
		this.enabled = params.enabled;
		this.layer = params.layer;
		this.clearColor = params.clearColor;
		this.clearDepth = params.clearDepth;
		this.clearStencil = params.clearStencil;
		this.additionalObjects = params.additionalObjects;
	}
}

/**
 * Definition of a single canvas on the page.
 * initCanvas must be called with useOffscreenCanvas = true to take effect
 */
export class CanvasAttributes {
	/** Canvas name. */
	readonly name: string;
	/** Enable rendering. */
	enabled = true;
	/** Html canvas. */
	readonly canvas: HTMLCanvasElement;
	/** Rendering context associated with the canvas. */
	readonly context: ImageBitmapRenderingContext;
	/** The layout to render. If unset, no layout is rendered. */
	useLayout?: string;
	/** Canvas layouts. */
	readonly layouts = new Map<string, CanvasLayout>;
	/** Auto resize this canvas to fit its container. */
	autoResize: boolean;
	/** Canvas width. Ignored if autoResize is set to true or a width parameter is passed to renderMultiCanvas() */
	width?: number;
	/** Canvas height. Ignored if autoResize is set to true or a height parameter is passed to renderMultiCanvas() */
	height?: number;

	constructor(name: string, canvas: HTMLCanvasElement, context: ImageBitmapRenderingContext, autoResize: boolean) {
		this.name = name;
		this.canvas = canvas;
		this.context = context;
		this.autoResize = autoResize;
	}

	addLayout(layout: CanvasLayout): void {
		this.layouts.set(layout.name, layout);
	}

	getLayout(name: string): CanvasLayout | null {
		return this.layouts.get(name) ?? null;
	}

	static readonly defaultLayout = 'default';
}

type RenderTargetEntry = {
	renderTarget: RenderTarget | null;
	viewport: ReadonlyVec4;
}

const defaultViewport = new Viewport();

class GraphicsClass {
	static #pixelRatio = /*window.devicePixelRatio ?? */1.0;
	static #viewport = vec4.create();
	static #scissor = vec4.create();
	static #extensions = new Map<string, any>();
	static #autoResize = false;
	static isWebGL = false;
	static isWebGL2 = false;
	static isWebGLAny = false;
	static isWebGPU = false;
	static autoClear = true;
	static autoClearColor = false;
	static autoClearDepth = true;
	static autoClearStencil = true;
	static #defines = new Map<string, string>();
	//static #globalIncludeCode = '';
	static speed = 1.0;
	static #timeOrigin = performance.now();
	static #time = 0;
	static #running = false;
	static #lastTick = performance.now();
	static currentTick = 0;
	static #renderBuffers = new Set<WebGLRenderbuffer>();
	static #renderTargetStack: RenderTargetEntry[] = [];
	static #readyPromiseResolve: (value: boolean) => void;
	static readonly ready = new Promise<boolean>((resolve) => this.#readyPromiseResolve = resolve);
	// Canvas used when useOffscreenCanvas is set to false
	static #canvas?: HTMLCanvasElement;
	static #canvases = new Map<string, CanvasAttributes>();
	static #width = 300;
	static #height = 150;
	static #offscreenCanvas?: OffscreenCanvas;
	static #forwardRenderer: Renderer;
	//static #webGPURenderer?: WebGPURenderer;
	static glContext: WebGLAnyRenderingContext;
	static #bipmapContext?: ImageBitmapRenderingContext | null;
	static #pickedEntity: Entity | null = null;
	static #animationFrame = 0;
	static ANGLE_instanced_arrays: ANGLE_instanced_arrays;
	static OES_texture_float_linear: any;
	static #mediaRecorder?: MediaRecorder;
	static dragging = false;
	static #allowTransfertBitmap = true;// TODO: find a better way to do that
	static readonly #frameRateSamples = 50 as const;
	static readonly #times: number[] = [];
	static #timesHead = 0;
	static #timeTotal = 0;
	static #mouseDownFunc = (event: MouseEvent): void => this.#mouseDown(event);
	static #mouseMoveFunc = (event: MouseEvent): void => this.#mouseMove(event);
	static #mouseUpFunc = (event: MouseEvent): void => this.#mouseUp(event);
	static #mouseClickFunc = (event: MouseEvent): void => this.#mouseClick(event);
	static #mouseDblClickFunc = (event: MouseEvent): void => this.#mouseDblClick(event);
	static #keyDownFunc = (event: KeyboardEvent): void => GraphicsEvents.keyDown(event, event.target as HTMLCanvasElement);
	static #keyUpFunc = (event: KeyboardEvent): void => GraphicsEvents.keyUp(event, event.target as HTMLCanvasElement);
	static #wheelFunc = (event: WheelEvent): void => this.#wheel(event);
	static #touchStartFunc = (event: TouchEvent): void => GraphicsEvents.touchStart(this.#pickedEntity, event);
	static #touchMoveFunc = (event: TouchEvent): void => GraphicsEvents.touchMove(this.#pickedEntity, event);
	static #touchCancelFunc = (event: TouchEvent): void => GraphicsEvents.touchCancel(this.#pickedEntity, event);
	static #pointerDownFunc = (event: PointerEvent): void => this.#pointerDown(event);
	static #pointerMoveFunc = (event: PointerEvent): void => this.#pointerMove(event);
	static #pointerUpFunc = (event: PointerEvent): void => this.#pointerUp(event);
	static readonly #exportVideo: {
		recording: boolean;
		/** Canvas to export */
		canvas?: CanvasAttributes;
		dstCanvas?: HTMLCanvasElement;
		/** Rendering context */
		ctx?: CanvasRenderingContext2D;
		/** The top coordinate of the area to export. Default to 0. */
		top?: number;
		/** The left coordinate of the area to export. Default to 0. */
		left?: number;
		/** The width of the area to export. Default to the canvas width. */
		width?: number;
		/** The height of the area to export. Default to the canvas height. */
		height?: number;
		mediaRecorder?: MediaRecorder;
	} = {
			recording: false
		};

	static {
		this.setShaderPrecision(ShaderPrecision.Medium);
		this.setShaderQuality(ShaderQuality.Medium);
		this.setShaderDebugMode(ShaderDebugMode.None);


		// old stuff

		// Internal use only

		//this.frameBuffers = new Set();


		if (TESTING) {
			//this.setIncludeCode('TESTING', '#define TESTING');
			this.setDefine('TESTING');
		}

		//this.setIncludeCode('MAX_HARDWARE_BONES', '#define MAX_HARDWARE_BONES ' + MAX_HARDWARE_BONES);
		this.setDefine('MAX_HARDWARE_BONES', `${MAX_HARDWARE_BONES}`);

		// Frame rate sample initialization
		let samples = this.#frameRateSamples;
		while (samples--) {
			this.#times.push(0);
		}
	}

	static async initCanvas(contextAttributes: GraphicsInitOptions = {}): Promise<typeof GraphicsClass> {
		if (contextAttributes.useOffscreenCanvas) {
			this.#offscreenCanvas = new OffscreenCanvas(0, 0);
		} else {
			this.#canvas = contextAttributes.canvas ?? createElement('canvas');
			ShortcutHandler.addContext('3dview', this.#canvas);
			this.#width = this.#canvas.width;
			this.#height = this.#canvas.height;
			this.listenCanvas(this.#canvas);
		}
		/*
		if (!this.#canvas.hasAttribute('tabindex')) {
			this.#canvas.setAttribute('tabindex', "1");
		}
		*/

		await this.#initContext(contextAttributes);
		this.#initObserver();

		// init state
		if (this.glContext) {
			WebGLRenderingState.enable(GL_CULL_FACE);
		}
		// init state end
		//this.clearColor = vec4.fromValues(0, 0, 0, 255);

		const autoResize = contextAttributes.autoResize;
		if (autoResize !== undefined) {
			this.autoResize = autoResize;
		}

		this.#readyPromiseResolve(true);
		return this;
	}

	static addCanvas(options: AddCanvasOptions): CanvasAttributes | null {
		const canvas = options.canvas ?? createElement('canvas');
		ShortcutHandler.addContext('3dview', canvas);
		let attributes = this.#canvases.get(options.name);
		if (attributes) {
			return attributes;
		}

		this.listenCanvas(canvas);

		try {
			const bipmapContext = canvas.getContext('bitmaprenderer');
			if (!bipmapContext) {
				return null;
			}
			attributes = new CanvasAttributes(options.name, canvas, bipmapContext, options.autoResize ?? false);
			attributes.width = options.width;
			attributes.height = options.height;
			attributes.useLayout = options.useLayout;

			const layouts = attributes.layouts;
			let useLayout: string | undefined;
			if (options.layouts) {
				useLayout = options.useLayout;
				for (const layout of options.layouts) {
					layouts.set(layout.name, layout);
				}
			} else if (options.views) {
				useLayout = CanvasAttributes.defaultLayout;
				attributes.useLayout = useLayout;
				const layout: CanvasLayout = new CanvasLayout(useLayout, options.views);//{ name: useLayout, views: options.views };
				layouts.set(layout.name, layout);
			} else {
				useLayout = CanvasAttributes.defaultLayout;
				attributes.useLayout = useLayout;
				const scene = options.scene;
				const layout: CanvasLayout = new CanvasLayout(useLayout);//{ name: useLayout, views: [] };
				if (scene === undefined || scene instanceof Scene) {
					//layout.views.push({ scene: scene, viewport: { x: 0, y: 0, width: 1, height: 1 } });
					layout.addView(new CanvasView({ name: 'all', scene: scene, viewport: new Viewport() }));
				} else {
					layout.addView(scene);//views.push(scene);
				}
				layouts.set(layout.name, layout);
			}

			/*
			{
				name: options.name ?? ' ',
				enabled: true,
				canvas: canvas,
				context: bipmapContext,
				layouts: layouts,
				autoResize: options.autoResize ?? false,
				useLayout: useLayout,
			};
			*/

			this.#canvases.set(options.name, attributes);
			return attributes;
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
		} catch (e) { }
		return null;
	}

	static removeCanvas(name: string): void {
		const canvasAttributes = this.#canvases.get(name);
		if (canvasAttributes) {
			this.unlistenCanvas(canvasAttributes.canvas);
			this.#canvases.delete(name);
		}
	}

	static enableCanvas(name: string, enable: boolean): void {
		const canvasAttributes = this.#canvases.get(name)
		if (canvasAttributes) {
			canvasAttributes.enabled = enable;
		}
	}

	static getCanvas(name: string): CanvasAttributes | null {
		return this.#canvases.get(name) ?? null;
	}

	static listenCanvas(canvas: HTMLCanvasElement): void {
		canvas.addEventListener('mousedown', this.#mouseDownFunc);
		canvas.addEventListener('mousemove', this.#mouseMoveFunc);
		canvas.addEventListener('mouseup', this.#mouseUpFunc);
		canvas.addEventListener('click', this.#mouseClickFunc);
		canvas.addEventListener('dblclick', this.#mouseDblClickFunc);
		canvas.addEventListener('keydown', this.#keyDownFunc);
		canvas.addEventListener('keyup', this.#keyUpFunc);
		canvas.addEventListener('wheel', this.#wheelFunc);
		canvas.addEventListener('touchstart', this.#touchStartFunc);
		canvas.addEventListener('touchmove', this.#touchMoveFunc);
		canvas.addEventListener('touchcancel', this.#touchCancelFunc);
		canvas.addEventListener('pointerdown', this.#pointerDownFunc);
		canvas.addEventListener('pointermove', this.#pointerMoveFunc);
		canvas.addEventListener('pointerup', this.#pointerUpFunc);
		canvas.addEventListener('contextmenu', (event: Event) => event?.preventDefault());
		if (!canvas.hasAttribute('tabindex')) {
			canvas.setAttribute('tabindex', "1");
		}
	}

	static unlistenCanvas(canvas: HTMLCanvasElement): void {
		canvas.removeEventListener('mousedown', this.#mouseDownFunc);
		canvas.removeEventListener('mousemove', this.#mouseMoveFunc);
		canvas.removeEventListener('mouseup', this.#mouseUpFunc);
		canvas.removeEventListener('click', this.#mouseClickFunc);
		canvas.removeEventListener('dblclick', this.#mouseDblClickFunc);
		canvas.removeEventListener('keydown', this.#keyDownFunc);
		canvas.removeEventListener('keyup', this.#keyUpFunc);
		canvas.removeEventListener('wheel', this.#wheelFunc);
		canvas.removeEventListener('touchstart', this.#touchStartFunc);
		canvas.removeEventListener('touchmove', this.#touchMoveFunc);
		canvas.removeEventListener('touchcancel', this.#touchCancelFunc);
		canvas.removeEventListener('pointerdown', this.#pointerDownFunc);
		canvas.removeEventListener('pointermove', this.#pointerMoveFunc);
		canvas.removeEventListener('pointerup', this.#pointerUpFunc);
	}

	static async pickEntity(canvas: HTMLCanvasElement, x: number, y: number): Promise<Entity | null> {
		if (this.isWebGLAny) {
			this.setDefine('PICKING_MODE');// TODO: this is only used for WebGL: use context in the renderer then remove this
			this.#allowTransfertBitmap = false;
			GraphicsEvents.tick(0, 0, performance.now(), 0, { pick: { canvas, position: vec2.fromValues(x, y) } });
			this.#allowTransfertBitmap = true;
			this.removeDefine('PICKING_MODE');// TODO: this is only used for WebGL: use context in the renderer then remove this

			const pixels = new Uint8Array(4);
			this.glContext?.readPixels(x, canvas.height - y, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
			const pickedEntityIndex = (pixels[0]! << 16) + (pixels[1]! << 8) + (pixels[2]!);
			return pickList.get(pickedEntityIndex) ?? null;
		} else {
			let pickingResolve: (value: Entity | null) => void;
			const p = new Promise<Entity | null>((resolve) => {
				pickingResolve = resolve;
			});
			GraphicsEvents.tick(0, 0, performance.now(), 0, { pick: { canvas, position: vec2.fromValues(x, y), resolve: pickingResolve! } });

			return p;
		}
	}

	static #mouseDown(event: MouseEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		htmlCanvas.focus();
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.mouseDown(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #mouseMove(event: MouseEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.mouseMove(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #mouseUp(event: MouseEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.mouseUp(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #mouseClick(event: MouseEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.mouseClick(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #mouseDblClick(event: MouseEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.mouseDblClick(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #wheel(event: WheelEvent): void {
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.wheel(x, y, event, event.target as HTMLCanvasElement);
		this.#pickedEntity = null;
		event.preventDefault();
	}

	static #pointerDown(event: PointerEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		htmlCanvas.focus();
		const x = event.offsetX;
		const y = event.offsetY;
		void this.pickEntity(htmlCanvas, x, y).then((pickedEntity: Entity | null) => {
			this.#pickedEntity = pickedEntity;
			// Not sure if we should get the picked entity before firing mouse down event. It may fire late or never
			GraphicsEvents.pick(x, y, htmlCanvas.width, htmlCanvas.height, this.#pickedEntity, event);
		});
		GraphicsEvents.pointerDown(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #pointerMove(event: PointerEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.pointerMove(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static #pointerUp(event: PointerEvent): void {
		const htmlCanvas = event.target as HTMLCanvasElement;
		const x = event.offsetX;
		const y = event.offsetY;
		GraphicsEvents.pointerUp(x, y, htmlCanvas.width, htmlCanvas.height, event, htmlCanvas);
	}

	static getDefinesAsString(material: Material): string {//TODOv3 rename var material
		const defines: string[] = [];
		for (const [name, value] of Object.entries(material.defines)) {
			if (value === false) {
				defines.push('#undef ' + name + ' ' + value);
			} else {
				defines.push('#define ' + name + ' ' + value);
			}
		}
		return defines.join('\n') + '\n';
	}

	static render(scene: Scene, camera: Camera, delta: number, context: RenderContext): void {
		if (MEASURE_PERFORMANCE) {
			WebGLStats.beginRender();
		}

		if (this.#offscreenCanvas) {
			const width = context.width ?? this.#offscreenCanvas.width;
			const height = context.height ?? this.#offscreenCanvas.height;
			this.#offscreenCanvas.width = width;
			this.#offscreenCanvas.height = height;
			this.setViewport(vec4.fromValues(0, 0, width, height));
			this.disableScissorTest();
		} else {
			const htmlCanvas = this.#canvas!;
			const parentElement = htmlCanvas.parentElement ?? (htmlCanvas.parentNode as ShadowRoot).host;
			if (this.autoResize && parentElement) {
				const width = context.width ?? parentElement.clientWidth;
				const height = context.height ?? parentElement.clientHeight;

				htmlCanvas.width = width * this.#pixelRatio;
				htmlCanvas.height = height * this.#pixelRatio;
				this.setViewport(vec4.fromValues(0, 0, width, height));
				this.disableScissorTest();
			}
		}

		this.renderBackground();//TODOv3 put in rendering pipeline

		const width = this.#canvas?.width ?? this.#offscreenCanvas?.width ?? 0;
		const height = this.#canvas?.height ?? this.#offscreenCanvas?.height ?? 0;

		if (camera.autoResize) {
			camera.left = -width;
			camera.right = width;
			camera.bottom = -height;
			camera.top = height;
			camera.aspectRatio = width / height;
		}

		const internalRenderContext: InternalRenderContext = {
			renderContext: context,
			width,
			height,
			time: context.time,
		}

		this.#forwardRenderer.render(scene, camera, delta, internalRenderContext);
		/*
		if (this.isWebGL || this.isWebGL2) {
			//this.#renderWebGL(scene, camera, delta, internalRenderContext);
		} else {
			if (this.isWebGPU) {
				this.#forwardRenderer!.render(scene, camera, delta, internalRenderContext);
				this.#webGPURenderer!.render(scene, camera, delta, internalRenderContext);
			}
		}
		*/

		if (this.#offscreenCanvas && context.transferBitmap !== false && this.#bipmapContext && this.#allowTransfertBitmap) {
			const bitmap = this.#offscreenCanvas.transferToImageBitmap();
			this.#bipmapContext.transferFromImageBitmap(bitmap);
		}

		if (MEASURE_PERFORMANCE) {
			if (USE_STATS) {
				WebGLStats.endRender();
			}
		}
	}

	static compute(mesh: Mesh, context: RenderContext, postCompute?: (commandEncoder: GPUCommandEncoder) => void): void {
		this.#forwardRenderer.compute(mesh,
			{
				renderContext: context,
				width: context.width!,
				height: context.height!,
				time: context.time,
			},
			postCompute,
		);
	}

	static renderMultiCanvas(delta: number, context: RenderContext = {}): void {
		// TODO: mutualize with the method render()
		for (const [, canvas] of this.#canvases) {
			if (canvas.enabled && (!context.pick || context.pick?.canvas === canvas.canvas)) {
				this.#renderMultiCanvas(canvas, delta, context);
			}
		}
	}

	static #renderMultiCanvas(canvas: CanvasAttributes, delta: number, context: RenderContext): void {
		// TODO: mutualize with the method render()
		if (MEASURE_PERFORMANCE) {
			WebGLStats.beginRender();
		}

		if (!context.forceRendering && !canvas.canvas.checkVisibility()) {
			return;
		}

		if (canvas.useLayout === undefined) {
			return;
		}

		if (this.#offscreenCanvas) {
			const htmlCanvas = canvas.canvas;
			const parentElement = htmlCanvas.parentElement ?? (htmlCanvas.parentNode as (ShadowRoot | null))?.host;
			let width: number;
			let height: number;
			if (canvas.autoResize && parentElement) {
				width = context.width ?? parentElement.clientWidth;
				height = context.height ?? parentElement.clientHeight;
			} else {
				width = canvas.width ?? context.width ?? canvas.canvas.width;
				height = canvas.height ?? context.height ?? canvas.canvas.height;
			}
			this.#offscreenCanvas.width = width;
			this.#offscreenCanvas.height = height;

			canvas.canvas.width = width * this.#pixelRatio;
			canvas.canvas.height = height * this.#pixelRatio;
		}

		this.renderBackground();//TODOv3 put in rendering pipeline

		let w = canvas.canvas.width;
		let h = canvas.canvas.height;
		const layout = canvas.layouts.get(canvas.useLayout);

		if (!layout) {
			return;
		}

		// TODO: optimize: sort once
		const sortedViews = [...layout.views.entries()].sort((a, b) => (a[1].layer ?? 0) - (b[1].layer ?? 0));
		for (const [, canvasScene] of sortedViews) {
			if (canvasScene.enabled === false) {
				continue;
			}

			const viewport = canvasScene.viewport ?? defaultViewport;

			// TODO: put that in the renderer (webgl only)
			const x = Math.round(viewport.x * canvas.canvas.width);
			const y = Math.round(viewport.y * canvas.canvas.height);
			w = Math.round((viewport.x + viewport.width) * canvas.canvas.width) - x;
			h = Math.round((viewport.y + viewport.height) * canvas.canvas.height) - y;
			const vp = vec4.fromValues(x, y, w, h);
			this.setViewport(vp);
			this.setScissor(vp);
			this.enableScissorTest();

			if (canvasScene.clearColor || canvasScene.clearDepth || canvasScene.clearStencil) {
				this.#forwardRenderer.clear(canvasScene.clearColor ?? false, canvasScene.clearDepth ?? false, canvasScene.clearStencil ?? false);
			}

			const composer = canvasScene.composer;
			if (composer?.enabled) {
				composer.setSize(w, h);
				composer.render(delta, context);
				break;
			}

			const scene = canvasScene.scene;
			const camera = canvasScene.camera ?? scene?.activeCamera;
			if (scene && camera) {
				if (camera.autoResize) {
					camera.left = -w;
					camera.right = w;
					camera.bottom = -h;
					camera.top = h;
					camera.aspectRatio = w / h;
				}

				const timePerCanvas = context.timePerCanvas?.[canvas.name];
				let time = timePerCanvas ?? context.time;
				if (timePerCanvas === null) {
					time = undefined;
				}

				this.#forwardRenderer.render(scene, camera, delta, {
					renderContext: context,
					width: canvas.canvas.width,
					height: canvas.canvas.height,
					viewport,
					time,
					view: canvasScene,
				});
			}

			// TODO: set in the previous state
			this.disableScissorTest();
		}

		if (this.#exportVideo.recording) {
			this.#exportVideo.ctx!.drawImage(canvas.canvas,
				this.#exportVideo.left!, this.#exportVideo.top!, this.#exportVideo.width!, this.#exportVideo.height!,
				0, 0, this.#exportVideo.width!, this.#exportVideo.height!);
		}

		if (this.#allowTransfertBitmap && context.transferBitmap !== false) {
			const bitmap = this.#offscreenCanvas!.transferToImageBitmap();
			canvas.context.transferFromImageBitmap(bitmap);
		}

		if (MEASURE_PERFORMANCE) {
			if (USE_STATS) {
				WebGLStats.endRender();
			}
		}
	}

	/**
	 * Transfers the content of the offscreen canvas to a bitmap an return the newly allocated bitmap.
	 *
	 * @remarks
	 *
	 * The caller is responsible to either consume or close the bitmap.
	 *
	 * @returns The transfered bitmap. If an error occur or Graphics was initialized with useOffscreenCanvas = false, null is returned.
	 */
	static transferOffscreenToImageBitmap(): ImageBitmap | null {
		try {
			const bitmap = this.#offscreenCanvas?.transferToImageBitmap()
			if (bitmap) {
				return bitmap;
			}
		} catch { }
		return null;
	}

	static renderBackground(): void {
		if (this.autoClear) {
			this.clear(this.autoClearColor, this.autoClearDepth, this.autoClearStencil);
		}
	}

	static clear(color: boolean, depth: boolean, stencil: boolean): void {
		let bits = 0;
		if (color) bits |= GL_COLOR_BUFFER_BIT;
		if (depth) bits |= GL_DEPTH_BUFFER_BIT;
		if (stencil) bits |= GL_STENCIL_BUFFER_BIT;

		//TODO check if doing a complete state reinitilisation is better ?
		if (this.glContext) {
			WebGLRenderingState.colorMask(VEC4_ALL_1);
			WebGLRenderingState.depthMask(true);
			WebGLRenderingState.stencilMask(Number.MAX_SAFE_INTEGER);
		}

		this.glContext?.clear(bits);
	}

	static #tick(time: DOMHighResTimeStamp): void {
		cancelAnimationFrame(this.#animationFrame);
		let queueTask;
		if (FULL_PATATE && TESTING) {
			queueTask = (task: () => void): void => {
				const mc = new MessageChannel();
				mc.port1.onmessage = (): void => task.apply(task);
				mc.port2.postMessage(null);
			}
		} else {
			this.#animationFrame = requestAnimationFrame((time: DOMHighResTimeStamp) => this.#tick(time));
		}

		this.#time = (time - this.#timeOrigin) * 0.001;
		const delta = (time - this.#lastTick) * this.speed * 0.001;
		if (this.#running) {
			++this.currentTick;

			// Compute average delta
			this.#timeTotal -= this.#times[this.#timesHead]!;
			this.#timeTotal += (this.#times[this.#timesHead++] = delta);
			this.#timesHead %= this.#frameRateSamples;
			GraphicsEvents.tick(delta, this.#timeTotal / this.#frameRateSamples, time, this.speed, {});
		}
		this.#lastTick = time;
		if (FULL_PATATE && TESTING) {
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
			queueTask!(() => this.#tick(performance.now()));
		}
	}

	static async #initContext(graphicOptions: GraphicsInitOptions = {}): Promise<void> {
		if (graphicOptions.type == 'webgpu') {
			this.#forwardRenderer = new WebGPURenderer();
			await this.#initWebGPUContext(graphicOptions.webGPU);
		} else {
			this.#initWebGLContext(graphicOptions.webGL);
			this.#forwardRenderer = new ForwardRenderer();

			WebGLRenderingState.setGraphics();
		}
	}

	static #initWebGLContext(contextAttributes: WebGLContextAttributes = {}): void {
		const canvas = this.#offscreenCanvas ?? this.#canvas;
		if (this.#offscreenCanvas) {
			//this.#bipmapContext = this.#canvas.getContext('bitmaprenderer');
		}
		if (!canvas) {
			return;
		}

		// we may want to cleanup the contextAttributes here
		try {
			try { // first try to create a webgl2 context
				if (DISABLE_WEBGL2) {
					throw new Error('webgl2 disabled');
				}
				this.glContext = (canvas.getContext('webgl2', contextAttributes) as WebGL2RenderingContext);
				if (this.glContext instanceof WebGL2RenderingContext) {
					this.isWebGL2 = true;
					this.isWebGLAny = true;
					WebGLShaderSource.isWebGL2 = true;
					this.setDefine('WEBGL2');
				} else {
				}
				// eslint-disable-next-line @typescript-eslint/no-unused-vars
			} catch (e) {
				this.glContext = (canvas.getContext('webgl', contextAttributes) as WebGLRenderingContext);
				if (this.glContext instanceof WebGLRenderingContext) {
					this.isWebGL = true;
					this.isWebGLAny = true;
					this.setDefine('WEBGL1');

					//TODO: put this in a separate function and alert the user in case of failure
					//these extensions are important
					// activate UNSIGNED_INT indices in drawElements
					this.getExtension('OES_element_index_uint');
					// activate floating point textures
					this.getExtension('OES_texture_float');
					// activate derivatives functions
					this.getExtension('OES_standard_derivatives');
					//activate writing in gl_FragDepth
					this.getExtension('EXT_frag_depth');
					// get access to drawElementsInstancedANGLE
					this.ANGLE_instanced_arrays = this.getExtension('ANGLE_instanced_arrays');
					// add MIN_EXT and MAX_EXT for blendEquation in webgl1 context. MIN_EXT and MAX_EXT have the same value as MIN and MAX
					this.getExtension('EXT_blend_minmax');
					//Depth texture https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_depth_texture
					this.getExtension('WEBGL_depth_texture');
					//https://developer.mozilla.org/en-US/docs/Web/API/EXT_sRGB
					this.getExtension('EXT_sRGB');

					//TODO: see https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/getExtension
				}
			}
			// WEBGL1 / WEBGL2 extensions

			// https://developer.mozilla.org/en-US/docs/Web/API/OES_texture_float_linear
			this.OES_texture_float_linear = this.getExtension('OES_texture_float_linear');

		} catch (error) {
			console.error(error);
			throw error;
		}
		if (this.glContext) {
			setTextureFactoryContext(this.glContext);
		}
	}

	static async #initWebGPUContext(attributes?: WebGPUAttributes): Promise<void> {
		const canvas = this.#offscreenCanvas ?? this.#canvas;
		if (!canvas) {
			return;
		}

		if (canvas.width === 0) {
			canvas.width = 1;
		}
		if (canvas.height === 0) {
			canvas.height = 1;
		}

		try {
			const context = canvas.getContext('webgpu');
			if (context == null) {
				throw new Error('unable to init WebGPU context');
			}
			WebGPUInternal.gpuContext = context;
			this.isWebGPU = true;
			setClipSpaceWebGPU();
			//context.configure(configuration);
			await this.#configureWebGPU(attributes);

		} catch (error) {
			console.error(error);
			throw error;
		}
	}

	static async #configureWebGPU(attributes?: WebGPUAttributes): Promise<boolean> {
		const adapter = await navigator.gpu.requestAdapter();
		if (!adapter) {
			return false;
		}

		const hasBGRA8unormStorage = adapter.features.has('bgra8unorm-storage');

		const configuration = attributes?.configuration ?? {};

		if (!configuration.device) {
			const requiredFeatures: GPUFeatureName[] = ['texture-compression-bc'];
			let requiredLimits: Record<string, GPUSize64 | undefined> = {};

			if (attributes?.requiredLimits) {
				requiredLimits = { ...requiredLimits, ...attributes?.requiredLimits };
			}

			if (attributes?.requiredFeatures) {
				requiredFeatures.push(...attributes?.requiredFeatures);
			}

			if (hasBGRA8unormStorage) {
				(requiredFeatures as string[]).push('bgra8unorm-storage');
			}
			(requiredFeatures as string[]).push('texture-formats-tier2');

			configuration.device = await adapter.requestDevice({
				requiredFeatures,
				requiredLimits,
			});
		}

		if (!configuration.format) {
			configuration.format = hasBGRA8unormStorage ? navigator.gpu.getPreferredCanvasFormat() : 'rgba8unorm';
		}

		this.#forwardRenderer.setDefine('PRESENTATION_FORMAT', configuration.format);

		WebGPUInternal.config = configuration as GPUCanvasConfiguration;
		WebGPUInternal.adapter = adapter;
		WebGPUInternal.device = configuration.device;
		WebGPUInternal.format = configuration.format;

		configuration.usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;

		WebGPUInternal.gpuContext.configure(configuration as GPUCanvasConfiguration);

		WebGPUInternal.depthTexture = WebGPUInternal.device.createTexture({
			//size: [WebGPUInternal.gpuContext.canvas.width, WebGPUInternal.gpuContext.canvas.height],
			size: [1, 1],
			format: "depth24plus",
			usage: GPUTextureUsage.RENDER_ATTACHMENT,
		});

		/*
		configuration.device.addEventListener('uncapturederror', event => {
			// Process the error
			console.info(event.error.message);
			// WebGPU error won't go to  the console
			event.preventDefault();
		});
		*/
		return true;
	}

	static setShaderPrecision(shaderPrecision: ShaderPrecision): void {
		this.removeDefine('LOW_PRECISION');
		this.removeDefine('MEDIUM_PRECISION');
		this.removeDefine('HIGH_PRECISION');
		switch (shaderPrecision) {
			case ShaderPrecision.Low:
				this.setDefine('LOW_PRECISION');
				break;
			case ShaderPrecision.Medium:
				this.setDefine('MEDIUM_PRECISION');
				break;
			case ShaderPrecision.High:
				this.setDefine('HIGH_PRECISION');
				break;
		}
	}

	static setShaderQuality(shaderQuality: ShaderQuality): void {
		this.setDefine('SHADER_QUALITY', `${shaderQuality}`);
	}

	static setShaderDebugMode(shaderDebugMode: ShaderDebugMode): void {
		this.setDefine('SHADER_DEBUG_MODE', `${shaderDebugMode}`);
	}

	static setDefine(name: string, value = ''): void {
		this.#defines.set(name, value);
	}

	static removeDefine(define: string): void {
		this.#defines.delete(define);
	}

	static getDefines(): Map<string, string> {
		return this.#defines;
	}

	/*
	static setIncludeCode(key: string, code: string) {
		this.#includeCode.set(key, code);
		this.#refreshIncludeCode();
	}

	static removeIncludeCode(key: string) {
		this.#includeCode.delete(key);
		this.#refreshIncludeCode();
	}

	static #refreshIncludeCode() {
		// TODO: remove this function and move this to getIncludeCode
		this.#globalIncludeCode = '';
		for (const code of this.#includeCode.values()) {
			this.#globalIncludeCode += code + '\n';
		}
	}

	static getIncludeCode() {
		return this.#globalIncludeCode;
	}
	*/

	/**
	 * Invalidate all shader (force recompile)
	 */
	static invalidateShaders(): void {
		if (this.#forwardRenderer) {
			this.#forwardRenderer.invalidateShaders();
		}

		/*for (let shader of this._materialsProgram) {
			shader.invalidate();
		}*/
	}

	static clearColor(clearColor: vec4): void {
		if (this.glContext) {
			WebGLRenderingState.clearColor(clearColor);
		}
	}

	static getClearColor(clearColor?: vec4): vec4 {
		return WebGLRenderingState.getClearColor(clearColor);
	}

	static clearDepth(clearDepth: GLclampf): void {
		if (this.glContext) {
			WebGLRenderingState.clearDepth(clearDepth);
		}
	}

	static clearStencil(clearStencil: GLint): void {
		if (this.glContext) {
			WebGLRenderingState.clearStencil(clearStencil);
		}
	}

	static setColorMask(mask: vec4): void {
		if (this.glContext) {
			WebGLRenderingState.colorMask(mask);
		}
	}

	static set autoResize(autoResize) {
		this.#autoResize = autoResize;
		if (autoResize) {
			this.checkCanvasSize();
		}
	}

	static get autoResize(): boolean {
		return this.#autoResize;
	}

	static getExtension(name: string): any {
		if (this.glContext) {
			if (this.#extensions.has(name)) {
				return this.#extensions.get(name);
			} else {
				const extension = this.glContext.getExtension(name);
				this.#extensions.set(name, extension);
				return extension;
			}
		}
		return null;
	}

	static set pixelRatio(pixelRatio) {
		this.#pixelRatio = pixelRatio;
		this.#updateSize();
	}

	static get pixelRatio(): number {
		return this.#pixelRatio;
	}

	static setSize(width: number | undefined, height: number | undefined): [number, number] {
		width = width ?? this.#width;
		height = height ?? this.#height;
		const previousWidth = this.#width;
		const previousHeight = this.#height;
		if (isNumeric(width)) {
			this.#width = width;
		}
		if (isNumeric(height)) {
			this.#height = height;
		}
		this.#updateSize();
		GraphicsEvents.resize(width, height);
		return [previousWidth, previousHeight];
	}

	static getSize(ret = vec2.create()): vec2 {
		ret[0] = this.#width;
		ret[1] = this.#height;
		return ret;
	}

	static #updateSize(): void {
		if (this.#canvas) {
			this.#canvas.width = this.#width * this.#pixelRatio;
			this.#canvas.height = this.#height * this.#pixelRatio;
		}
		if (this.#offscreenCanvas) {
			this.#offscreenCanvas.width = this.#width * this.#pixelRatio;
			this.#offscreenCanvas.height = this.#height * this.#pixelRatio;
		}

		//this.setViewport(vec4.fromValues(0, 0, this.#width, this.#height));///ODO: optimize
	}

	static setViewport(viewport: ReadonlyVec4): void {
		vec4.copy(this.#viewport, viewport);

		if (this.glContext) {
			WebGLRenderingState.viewport(viewport);
		}
	}

	/**
	 * @deprecated Please use `setViewport` instead.
	 */
	static set viewport(viewport: ReadonlyVec4) {
		this.setViewport(viewport);
	}

	/**
	 * @deprecated Please use `getViewport` instead.
	 */
	static get viewport(): vec4 {
		return this.getViewport(vec4.create());
	}

	static getViewport(out: vec4): vec4 {
		return vec4.copy(out, this.#viewport);
	}

	static setScissor(scissor: ReadonlyVec4): void {
		vec4.copy(this.#scissor, scissor);
		if (this.glContext) {
			WebGLRenderingState.scissor(scissor);
		}
	}

	/**
	 * @deprecated Please use `setScissor` instead.
	 */
	static set scissor(scissor: ReadonlyVec4) {
		this.setScissor(scissor);
	}

	static enableScissorTest(): void {
		if (this.glContext) {
			WebGLRenderingState.enable(GL_SCISSOR_TEST);
		}
	}

	static disableScissorTest(): void {
		if (this.glContext) {
			WebGLRenderingState.disable(GL_SCISSOR_TEST);
		}
	}

	static checkCanvasSize(): void {
		if (!this.#autoResize) {
			return;
		}
		const canvas = this.#canvas;
		if (!canvas?.parentElement) {
			return;
		}
		const width = canvas.parentElement.clientWidth;
		const height = canvas.parentElement.clientHeight;

		if (width !== this.#width
			|| height !== this.#height) {
			this.setSize(width, height);
			if (VERBOSE) {
				console.log('Resizing canvas ', width, height);
			}
		}
	}

	static #initObserver(): void {
		const callback: ResizeObserverCallback = entries => {
			entries.forEach(() => {
				this.checkCanvasSize();
			});
		};
		const resizeObserver = new ResizeObserver(callback);
		if (this.#canvas?.parentElement) {
			resizeObserver.observe(this.#canvas.parentElement);
		}
	}

	static play(): void {
		this.#running = true;
		this.#tick(performance.now());
	}

	static pause(): void {
		this.#running = false;
	}

	static isRunning(): boolean {
		return this.#running;
	}

	static createFramebuffer(): WebGLFramebuffer | null {
		if (this.isWebGPU) {
			// TODO: do WebGPU version
			return null;
		}
		if (ENABLE_GET_ERROR && DEBUG) {
			this.cleanupGLError();
		}
		const frameBuffer = this.glContext.createFramebuffer();
		if (ENABLE_GET_ERROR && DEBUG) {
			this.getGLError('createFramebuffer');
		}
		//this.frameBuffers.add(frameBuffer);
		return frameBuffer;
	}

	static deleteFramebuffer(frameBuffer: WebGLFramebuffer): void {
		this.glContext.deleteFramebuffer(frameBuffer);
	}

	static createRenderbuffer(): WebGLRenderbuffer | null {
		if (this.isWebGPU) {
			// TODO: do WebGPU version
			return null;
		}
		if (ENABLE_GET_ERROR && DEBUG) {
			this.cleanupGLError();
		}
		const renderBuffer = this.glContext.createRenderbuffer();
		if (ENABLE_GET_ERROR && DEBUG) {
			this.getGLError('createRenderbuffer');
		}
		if (renderBuffer) {
			this.#renderBuffers.add(renderBuffer);
		}
		return renderBuffer;
	}

	static deleteRenderbuffer(renderBuffer: WebGLRenderbuffer): void {
		if (this.isWebGPU) {
			// TODO: do WebGPU version
			return;
		}
		this.glContext.deleteRenderbuffer(renderBuffer);
	}

	/*
	setFramebuffer(framebuffer: WebGLFramebuffer) {
		framebuffer.bind();
		//this.glContext.bindFramebuffer(_gl.FRAMEBUFFER, framebuffer);
	}
	*/

	static pushRenderTarget(renderTarget: RenderTarget | null): void {
		const viewport = this.getViewport(vec4.create());
		this.#renderTargetStack.push({ renderTarget: renderTarget, viewport: viewport });
		this.#setRenderTarget(renderTarget, viewport);
	}

	static popRenderTarget(): void {
		const popResult = this.#renderTargetStack.pop();
		const target = this.#renderTargetStack[this.#renderTargetStack.length - 1];
		if (target) {
			this.#setRenderTarget(target.renderTarget, target.viewport);
		} else {
			if (popResult) {
				this.#setRenderTarget(null, popResult.viewport);
			}
		}
	}

	static #setRenderTarget(renderTarget: RenderTarget | null, viewport: ReadonlyVec4): void {
		if (this.isWebGPU) {
			// TODO: do WebGPU version
			return;
		}
		if (!renderTarget) {
			if (ENABLE_GET_ERROR && DEBUG) {
				this.cleanupGLError();
			}
			this.glContext.bindFramebuffer(GL_FRAMEBUFFER, null);
			if (ENABLE_GET_ERROR && DEBUG) {
				this.getGLError('bindFramebuffer');
			}
			this.setViewport(viewport);
		} else {
			renderTarget.bind();
		}
	}

	static savePicture(scene: Scene, camera: Camera, filename: string, width: number | undefined, height: number | undefined, type?: string, quality?: number): void {
		const previousWidth = this.#width;
		const previousHeight = this.#height;
		const previousAutoResize = this.autoResize;
		try {
			this.autoResize = false;
			this.setSize(width, height);
			this.render(scene, camera, 0, { DisableToolRendering: true });
			void this._savePicture(filename, type, quality);
		} finally {
			this.autoResize = previousAutoResize;
			this.setSize(previousWidth, previousHeight);
		}
	}

	static async exportCanvas(name: string, filename: string, width: number | undefined, height: number | undefined, type?: string, quality?: number): Promise<boolean> {
		const canvasDefinition = this.#canvases.get(name);
		if (!canvasDefinition) {
			return false;
		}

		try {
			this.#allowTransfertBitmap = false;
			this.#renderMultiCanvas(canvasDefinition, 0, { DisableToolRendering: true, width, height, forceRendering: true });
			await this._savePicture(filename, type, quality);
			this.#allowTransfertBitmap = true;
		} catch (e) {
			console.info(e);
		}

		return true;
	}

	/**
	 * Creates a Blob object representing the image contained in requested canvas
	 * @param name Name of the canvas to get the blob of.
	 * @param options
	 * @returns
	 */
	static async exportCanvasToBlob(name: string, options?: ExportCanvasToBlobOptions): Promise<Blob | null> {
		const canvasDefinition = this.#canvases.get(name);
		if (!canvasDefinition) {
			return null;
		}

		try {
			this.#allowTransfertBitmap = false;
			this.#renderMultiCanvas(canvasDefinition, 0, { DisableToolRendering: true, forceRendering: true });
			//const blob = await this.toBlob(options?.type, options?.quality);
			let blob: Blob | null = null;
			const srcCanvas = this.#canvas ?? this.#offscreenCanvas;
			if (srcCanvas) {
				const width = options?.width ?? srcCanvas.width;
				const height = options?.height ?? srcCanvas.height;
				const dstCanvas = new OffscreenCanvas(width, height);
				const ctx = dstCanvas.getContext('2d');
				if (ctx) {
					ctx.drawImage(srcCanvas, options?.left ?? 0, options?.top ?? 0, width, height, 0, 0, width, height);
					blob = await dstCanvas.convertToBlob({ type: options?.type, quality: options?.quality }) ?? null;
				}
			}
			return blob;
		} catch (e) {
			console.info(e);
		} finally {
			this.#allowTransfertBitmap = true;
		}

		return null;
	}

	static async savePictureAsFile(filename: string, type?: string, quality?: number): Promise<File> {
		return new File([await this.toBlob(type, quality) ?? new Blob()], filename)
	}

	static async toBlob(type?: string, quality?: number): Promise<Blob | null> {
		let promiseResolve: (value: Blob | null) => void;
		const promise = new Promise<Blob | null>((resolve) => {
			promiseResolve = resolve;
		});
		const callback = function (blob: Blob | null): void {
			promiseResolve(blob);
		};
		if (this.#canvas) {
			this.#canvas.toBlob(callback, type, quality);
		} else {
			const blob = await this.#offscreenCanvas?.convertToBlob({ type, quality });
			promiseResolve!(blob ?? null);
		}
		return promise;
	}

	static async _savePicture(filename: string, type?: string, quality?: number): Promise<void> {
		/*
		const callback = function (blob) {
			//saveFile(filename, blob);
		};
		this.#canvas.toBlob(callback);*/
		saveFile(await this.savePictureAsFile(filename, type, quality));
	}

	static startRecording(frameRate = 60, bitsPerSecond: number, canvas?: HTMLCanvasElement): void {
		const recordCanvas = canvas ?? this.#canvas;
		if (recordCanvas) {
			const stream = recordCanvas.captureStream(frameRate);
			this.#mediaRecorder = new MediaRecorder(stream, { mimeType: RECORDER_MIME_TYPE, bitsPerSecond: bitsPerSecond });
			this.#mediaRecorder.start();
		}
	}

	static stopRecording(fileName = RECORDER_DEFAULT_FILENAME): void {
		if (!this.#mediaRecorder) {
			return;
		}
		this.#mediaRecorder.ondataavailable = (event): void => {
			const blob = new Blob([event.data], { 'type': RECORDER_MIME_TYPE });
			saveFile(new File([blob], fileName));
		}
		this.#mediaRecorder.stop();
		//Stop the canvas stream
		this.#mediaRecorder?.stream.getVideoTracks()?.[0]?.stop();
	}

	/**
	 * Creates a Blob object representing the image contained in requested canvas
	 * @param name Name of the canvas to get the blob of.
	 * @param options
	 * @returns
	 */
	static async exportCanvasToVideo(name: string, options?: ExportCanvasToVideoOptions): Promise<((filename: string) => void) | null> {
		const canvasDefinition = this.#canvases.get(name);
		if (!canvasDefinition) {
			return null;
		}

		const mimeType = getMediaRecorderMimeType(options?.mimeType ?? RECORDER_MIME_TYPE);
		if (!mimeType) {
			return null;
		}

		try {
			this.#exportVideo.canvas = canvasDefinition;
			const srcCanvas = this.#canvas ?? this.#offscreenCanvas;
			if (srcCanvas) {
				const width = options?.width ?? srcCanvas.width;
				const height = options?.height ?? srcCanvas.height;
				const dstCanvas = createElement('canvas', { width, height });//new OffscreenCanvas(width, height);
				const ctx = dstCanvas.getContext('2d');
				if (ctx) {
					this.#exportVideo.dstCanvas = dstCanvas;
					this.#exportVideo.ctx = ctx;
					this.#exportVideo.top = options?.top ?? 0;
					this.#exportVideo.left = options?.left ?? 0;
					this.#exportVideo.width = width;
					this.#exportVideo.height = height;

					const stream = dstCanvas.captureStream(options?.frameRate);

					const mediaRecorder = new MediaRecorder(stream, { mimeType, bitsPerSecond: options?.bitsPerSecond });
					mediaRecorder.start();
					this.#exportVideo.mediaRecorder = mediaRecorder;

					this.#exportVideo.recording = true;

					const stopFunc = (filename: string) => {
						if (!this.#exportVideo.recording || !this.#exportVideo.mediaRecorder) {
							return;
						}
						// stop recording
						this.#exportVideo.recording = false;
						const mediaRecorder = this.#exportVideo.mediaRecorder

						mediaRecorder.ondataavailable = (event): void => {
							const blob = new Blob([event.data], { type: mimeType });
							saveFile(new File([blob], filename));
						}
						mediaRecorder.stop();
						//Stop the canvas stream
						mediaRecorder?.stream.getVideoTracks()?.[0]?.stop();
					}

					return stopFunc;
				}
			}
		} catch (e) {
			console.info(e);
		}

		return null;
	}

	static getParameter(param: GLenum): any {
		return this.glContext?.getParameter(param);
	}

	static cleanupGLError(): void {
		this.glContext?.getError();//empty the error
	}

	static getGLError(context: string): void {
		const glError = this.glContext?.getError() ?? 0;
		if (glError) {
			console.error(`GL Error in ${context} : `, glError);
		}
	}

	static useLogDepth(use: boolean): void {
		if (use) {
			this.setDefine('USE_LOG_DEPTH');
		} else {
			this.removeDefine('USE_LOG_DEPTH');
		}
	}

	static getTime(): number {
		return this.#time;
	}
	/*
	static getWidth() {
		return this.#width;
	}

	static getHeight() {
		return this.#height;
	}
	*/

	static getOnScreenCanvas(): HTMLCanvasElement | undefined {
		return this.#canvas;
	}

	static getForwardRenderer(): Renderer {
		return this.#forwardRenderer;
	}
}

setGraphics(GraphicsClass);

export type GraphicsType = typeof GraphicsClass;


function getMediaRecorderMimeType(mimeType: string | string[]): string | null {
	if (typeof mimeType === 'string') {
		mimeType = [mimeType];
	}

	for (const type of mimeType) {
		if (MediaRecorder.isTypeSupported(type)) {
			return type;
		}
	}

	const defaultTypes = ['video/webm', 'video/mp4'];
	for (const type of defaultTypes) {
		if (MediaRecorder.isTypeSupported(type)) {
			return type;
		}
	}

	return null;
}
