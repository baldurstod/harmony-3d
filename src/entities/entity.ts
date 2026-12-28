import { mat3, mat4, quat, ReadonlyQuat, ReadonlyVec3, vec3, vec4 } from 'gl-matrix';
import { JSONObject } from 'harmony-types';
import { HarmonyMenuItems, HarmonyMenuItemsDict, promptI18n } from 'harmony-ui';
import { DEBUG, VERBOSE } from '../buildoptions';
import { Camera } from '../cameras/camera';
import { JSONLoader } from '../importers/jsonloader';
import { Material } from '../materials/material';
import { BoundingBox } from '../math/boundingbox';
import { DEG_TO_RAD } from '../math/constants';
import { clamp, generateRandomUUID } from '../math/functions';
import { Intersection } from '../raycasting/intersection';
import { Raycaster } from '../raycasting/raycaster';
import { Scene } from '../scenes/scene';
import { Properties, Property, PropertyValues } from '../utils/properties';
import { stringToQuat, stringToVec3 } from '../utils/utils';
import { registerEntity } from './entities';
import { EntityObserver } from './entityobserver';
import { pickList } from './picklist';

const X_VECTOR = vec3.fromValues(1, 0, 0);
const Y_VECTOR = vec3.fromValues(0, 1, 0);
const Z_VECTOR = vec3.fromValues(0, 0, 1);

const tempVec3_1 = vec3.create();
const tempVec3_2 = vec3.create();
const tempVec3_3 = vec3.create();
const tempVec3_4 = vec3.create();
const tempQuat = quat.create();
const tempQuat2 = quat.create();
const tempQuat3 = quat.create();
const tempMat4 = mat4.create();
const _upVector = vec3.fromValues(0, 0, 1);

let incrementalPickingId = 0;

export const IDENTITY_QUAT = quat.create();
export const IDENTITY_VEC3 = vec3.create();
export const UNITY_VEC3 = vec3.fromValues(1, 1, 1);

export const LAYER_MAX = 50;

export enum EngineEntityAttributes {
	IsTool = 'engine.entity.is_tool',
}

export interface EntityParameters {
	name?: string;
	parent?: Entity;
	childs?: Entity[];
	position?: vec3;
	quaternion?: quat;
	scale?: vec3 | number;
	hideInExplorer?: boolean;
	castShadow?: boolean;
	receiveShadow?: boolean;
	visible?: boolean;
	attributes?: Record<string, any>;
}

export type DynamicParams = Record<string, DynamicParam>//TODO: create a map;
export type DynamicParam = any/*TODO: create an actual type*/;

export class Entity {
	static addSubMenu: HarmonyMenuItems;
	id = generateRandomUUID();
	#wireframe?: number = undefined;
	#hideInExplorer = false;
	#serializable = true;
	#castShadow?: boolean;
	#receiveShadow?: boolean;
	#visible?: boolean;
	#playing = true;
	#worldMatrix = mat4.create();
	#name = '';
	#children = new Set<Entity>();
	#attributes = new Map<string, any>();
	#pickingColor?: vec3;
	enumerable = true;
	animable = false;
	resetable = false;
	_position = vec3.create();
	_quaternion = quat.create();
	_scale = vec3.clone(UNITY_VEC3);
	_mvMatrix = mat4.create();
	_normalMatrix = mat3.create();
	_parent: Entity | null = null;
	materialsParams: DynamicParams = {};
	isRenderable = false;
	lockPos = false;// TODO: remove
	lockRot = false;// TODO: remove
	drawOutline = false;
	// Prevents updates from animation system
	locked = false;
	lockPosition = false;
	lockRotation = false;
	lockScale = false;
	static editMaterial: (entity: Entity) => void;
	readonly properties = new Properties()//Map<string, any>();
	loadedPromise?: Promise<any>;
	#layer?: number = undefined;
	readonly transparent = false as const;

	constructor(params?: EntityParameters) {
		this.setParameters(params);
	}

	setParameters(parameters?: EntityParameters): void {
		if (!parameters) {
			return;
		}

		if (parameters.name) {
			this.#name = parameters.name;
		}
		if (parameters.parent) {
			this.parent = parameters.parent;
		}
		if (parameters.childs) {
			parameters.childs.forEach((child: Entity) => this.addChild(child));
		}
		if (parameters.position) {
			this.setPosition(parameters.position);
		}
		if (parameters.quaternion) {
			this.setOrientation(parameters.quaternion);
		}
		if (parameters.scale) {
			if (typeof parameters.scale === 'number') {
				this.setScale(vec3.fromValues(parameters.scale, parameters.scale, parameters.scale));
			} else {
				this.setScale(parameters.scale);
			}
		}
		if (parameters.hideInExplorer) {
			this.hideInExplorer = parameters.hideInExplorer;
		}
		if (parameters.castShadow) {
			this.castShadow = parameters.castShadow;
		}
		if (parameters.receiveShadow) {
			this.receiveShadow = parameters.receiveShadow;
		}

		if (parameters.visible !== undefined) {
			this.setVisible(parameters.visible);
		}

		for (const name in parameters.attributes) {
			this.setAttribute(name, parameters.attributes[name]);
		}
	}

	set name(name) {
		const oldValue = this.#name;
		this.#name = name;
		if (oldValue != name) {
			EntityObserver.propertyChanged(this, 'name', oldValue, name);
		}
	}

	get name(): string {
		return this.#name;
	}

	setPosition(position: ReadonlyVec3): void {
		if (this.locked) {
			return;
		}
		const oldValue = vec3.copy(tempVec3_4, this._position);
		vec3.copy(this._position, position);
		if (!vec3.exactEquals(oldValue, position)) {
			EntityObserver.propertyChanged(this, 'position', oldValue, position);
		}
	}

	getPosition(position: vec3 = vec3.create()): vec3 {
		return vec3.copy(position, this._position);
	}

	/**
	 * @deprecated Please use `setPosition` instead.
	 */
	set position(position: vec3) {
		this.setPosition(position);
	}

	/**
	 * @deprecated Please use `getPosition` instead.
	 */
	get position(): vec3 {
		return this.getPosition();
	}

	getWorldPosition(vec = vec3.create()): vec3 {
		if (this._parent) {
			this._parent.getWorldPosition(vec);
			this._parent.getWorldOrientation(tempQuat);
			vec3.mul(tempVec3_3, this._position, this._parent.getWorldScale(tempVec3_3));
			vec3.transformQuat(tempVec3_3, tempVec3_3, tempQuat);
			vec3.add(vec, vec, tempVec3_3);
		} else {
			vec3.copy(vec, this._position);
		}
		return vec;
	}

	getPositionFrom(other: Entity, vec = vec3.create()): vec3 {
		this.getWorldPosition(tempVec3_1);
		other.getWorldPosition(tempVec3_2);

		return vec3.sub(vec, tempVec3_2, tempVec3_1);
	}

	setWorldPosition(position: ReadonlyVec3): void {
		if (this._parent) {
			this._parent.getWorldPosition(tempVec3_1);
			this._parent.getWorldOrientation(tempQuat);
			vec3.sub(tempVec3_1, position, tempVec3_1);
			quat.invert(tempQuat, tempQuat);
			vec3.transformQuat(tempVec3_1, tempVec3_1, tempQuat);
			this.setPosition(tempVec3_1);
		} else {
			this.setPosition(position);
		}
	}

	/**
	 * @deprecated Use getWorldOrientation instead.
	 */
	getWorldQuaternion(q = quat.create()): quat {
		return this.getWorldOrientation(q);
	}

	getWorldOrientation(q = quat.create()): quat {
		if (this._parent) {
			this._parent.getWorldOrientation(q);
			quat.mul(q, q, this._quaternion);
		} else {
			quat.copy(q, this._quaternion);
		}
		return q;
	}

	/**
	 * @deprecated Use setWorldOrientation instead.
	 */
	setWorldQuaternion(quaternion: ReadonlyQuat): void {
		this.setWorldOrientation(quaternion);
	}

	setWorldOrientation(quaternion: ReadonlyQuat): void {
		if (this._parent) {
			this._parent.getWorldOrientation(tempQuat);
			quat.invert(tempQuat, tempQuat);
			quat.mul(tempQuat, tempQuat, quaternion);
			this.setOrientation(tempQuat);
		} else {
			this.setOrientation(quaternion);
		}
	}

	getWorldScale(vec = vec3.create()): vec3 {
		if (this._parent) {
			this._parent.getWorldScale(vec);
			vec3.mul(vec, vec, this._scale);
		} else {
			vec3.copy(vec, this._scale);
		}
		return vec;
	}

	get positionAsString(): string {
		return `${this._position[0].toFixed(2)} ${this._position[1].toFixed(2)} ${this._position[2].toFixed(2)}`;
	}

	/**
	 * @deprecated Please use `setOrientation` instead.
	 */
	setQuaternion(quaternion: ReadonlyQuat): void {
		this.setOrientation(quaternion);
	}

	/**
	 * @deprecated Please use `getOrientation` instead.
	 */
	getQuaternion(quaternion: quat = quat.create()): quat {
		return this.getOrientation(quaternion);
	}

	setOrientation(quaternion: ReadonlyQuat): void {
		if (this.locked) {
			return;
		}
		const oldValue = quat.copy(tempQuat3, this._quaternion);
		quat.normalize(this._quaternion, quaternion);
		if (!quat.exactEquals(oldValue, this._quaternion)) {
			EntityObserver.propertyChanged(this, 'quaternion', oldValue, this._quaternion);
		}
	}

	getOrientation(quaternion: quat = quat.create()): quat {
		return quat.copy(quaternion, this._quaternion);
	}

	/**
	 * @deprecated Please use `setOrientation` instead.
	 */
	set quaternion(quaternion: ReadonlyQuat) {
		this.setOrientation(quaternion);
	}

	/**
	 * @deprecated Please use `getOrientation` instead.
	 */
	get quaternion(): quat {
		return this.getOrientation();
	}

	get quaternionAsString(): string {
		return `${this._quaternion[0].toFixed(2)} ${this._quaternion[1].toFixed(2)} ${this._quaternion[2].toFixed(2)} ${this._quaternion[3].toFixed(2)}`;
	}

	/**
	 * @deprecated Please use `setScale` instead.
	 */
	set scale(scale: vec3 | number) {
		this.setScale(scale);
	}

	/**
	 * @deprecated Please use `getScale` instead.
	 */
	get scale(): vec3 {
		return this.getScale();
	}

	setScale(scale: vec3 | number): void {
		if (this.locked) {
			return;
		}

		if (typeof scale === 'number') {
			vec3.set(this._scale, scale, scale, scale);
		} else {
			vec3.copy(this._scale, scale);
		}
	}

	getScale(out: vec3 = vec3.create()): vec3 {
		return vec3.copy(out, this._scale);
	}

	get worldMatrix(): mat4 {//TODO: remove ?
		//TODO: optimize
		this.getWorldPosition(tempVec3_1);
		this.getWorldOrientation(tempQuat);
		//console.error(...tempVec3_1);


		mat4.fromRotationTranslationScale(this.#worldMatrix, tempQuat, tempVec3_1, this.getWorldScale());
		return this.#worldMatrix;
	}

	setVisible(visible?: boolean): void {
		const oldValue = this.#visible;
		this.#visible = visible;
		if (oldValue != visible) {
			EntityObserver.propertyChanged(this, 'visible', oldValue, visible);
		}
	}

	/**
	 * @deprecated Please use `setVisible` instead.
	 */
	set visible(visible) {
		this.setVisible(visible);
	}

	/**
	 * @deprecated Please use `isVisible` instead.
	 */
	get visible(): boolean {
		return this.isVisible();
	}

	isVisible(): boolean {
		if (this.#visible === undefined) {
			return this._parent?.isVisible() ?? true;
		} else {
			return this.#visible;
		}
	}

	isVisibleSelf(): boolean | undefined {
		return this.#visible;
	}

	/**
	 * @deprecated Please use `isVisibleSelf` instead.
	 */
	get visibleSelf(): boolean | undefined {
		return this.#visible;
	}

	toggleVisibility(): void {
		const oldValue = this.#visible;
		if (this.#visible === undefined) {
			if (this.isVisible()) {
				this.setVisible(false);
			} else {
				this.setVisible(true);
			}
		} else if (this.#visible === true) {
			if (this._parent) {
				if (this._parent.isVisible()) {
					this.setVisible(false);
				} else {
					this.setVisible(undefined);
				}
			} else {
				this.setVisible(false);
			}
		} else { // false
			if (this._parent) {
				if (this._parent.isVisible()) {
					this.setVisible(undefined);
				} else {
					this.setVisible(true);
				}
			} else {
				this.setVisible(undefined);
			}
		}
		if (oldValue != this.#visible) {
			EntityObserver.propertyChanged(this, 'visible', oldValue, this.#visible);
		}
	}

	setPlaying(playing: boolean): void {
		const oldValue = this.#playing;
		this.#playing = playing;
		if (oldValue != playing) {
			EntityObserver.propertyChanged(this, 'playing', oldValue, playing);
		}
	}

	isPlaying(): boolean {
		return this.#playing;
	}

	togglePlaying(): void {
		this.setPlaying(!this.#playing);
	}

	do(action: string, params?: any): void {
		console.error('override me ', action, params);
	}

	#setParent(parent: Entity | null): void {
		EntityObserver.parentChanged(this, this._parent, parent);
		if (this._parent != null) {
			this._parent.removeChild(this);
		}
		if (this._parent != parent) {
			this._parent = parent;
		}
		this.#propagate();
		this.parentChanged(parent);
	}

	// eslint-disable-next-line @typescript-eslint/no-empty-function, @typescript-eslint/no-unused-vars
	parentChanged(parent: Entity | null): void {
	}

	*getParentIterator(): Generator<Entity, null | undefined, unknown> {
		const ws = new WeakSet<Entity>();

		let current = this._parent;

		while (current) {
			ws.add(current);
			yield current;

			current = current.parent;
			if (!current || ws.has(current)) {
				return null;
			}
		}
	}

	remove(): void {
		if (this._parent != null) {
			this.#setParent(null);
		}
	}

	removeThis(): void {
		for (const child of this.#children) {
			child.parent = this.parent;
		}
		this.remove();
	}

	removeChildren(): void {
		for (const child of this.#children) {
			child.remove();
		}
	}

	disposeChildren(): void {
		for (const child of this.#children) {
			child.dispose();
		}
	}

	removeSiblings(): void {
		if (this._parent != null) {
			for (const child of this._parent.#children) {
				if (child !== this) {
					child.remove();
				}
			}
		}
	}

	removeSimilarSiblings(): void {
		if (this._parent != null) {
			const constructorName = this.constructor.name;
			for (const child of this._parent.#children) {
				if (child !== this && child.constructor.name === constructorName) {
					child.remove();
				}
			}
		}
	}

	set parent(parent: Entity | null) {
		if (parent) {
			parent.addChild(this);
		}
		/*if (parent instanceof Entity) {
		} else {
			if (DEBUG) {
				console.log(parent, ' is not instanceof Entity');
			}
		}*/
	}

	get parent(): Entity | null {
		return this._parent;
	}

	get root(): Entity {
		// eslint-disable-next-line @typescript-eslint/no-this-alias
		let currentEntity: Entity = this;
		let parent: Entity | null;
		while (currentEntity) {
			parent = currentEntity._parent;
			if (parent) {
				currentEntity = parent;
			} else {
				return currentEntity;
			}
		}
		return currentEntity;
	}

	addChild(child?: Entity | null): Entity | null {
		if (!child) {
			return null;
		}
		/*
		if (!(child instanceof Entity)) {
			if (DEBUG) {
				console.log(child, ' is not instanceof Entity');
			}
			return null;
		}
		*/
		if (child === this) {
			if (DEBUG) {
				console.log('Cannot add an entity as child of itself');
			}
			return null;
		}
		if (this.#children.has(child)) {
			if (VERBOSE) {
				console.info(child, ' is already a child of ', this);
			}
			return null;
		}
		if (this.isParent(child)) {
			if (DEBUG) {
				console.info(child, ' is parent of ', this);
			}
			return null;
		}

		this.#children.add(child);
		EntityObserver.childAdded(this, child);
		child.#setParent(this);
		return child;
	}

	addChilds(...childs: Entity[]): void {
		childs.forEach(child => this.addChild(child));
	}

	isParent(parent: Entity): boolean {
		const _parent = this._parent;
		if (_parent) {
			if (_parent === parent) {
				return true;
			} else {
				return _parent.isParent(parent);
			}
		}
		return false;
	}

	removeChild(child?: Entity | null): void {
		if (child && this.#children.has(child)) {
			this.#children.delete(child);
			child.#setParent(null);
			EntityObserver.childRemoved(this, child);
		} else {
			if (VERBOSE) {
				console.log(child, ' is not a child of ', this);
			}
		}
	}

	toString(): string {
		return this.#name !== undefined ? this.#name : '';
	}

	translate(v: vec3): void {
		vec3.add(tempVec3_1, this._position, v);
		this.setPosition(tempVec3_1);
	}

	translateOnAxis(axis: vec3, distance: number): Entity {
		vec3.transformQuat(tempVec3_1, axis, this._quaternion);
		vec3.scaleAndAdd(tempVec3_1, this._position, tempVec3_1, distance);
		this.setPosition(tempVec3_1);
		return this;
	}

	translateX(distance: number): Entity {//TODO: optimize inline
		return this.translateOnAxis(X_VECTOR, distance);
	}

	translateY(distance: number): Entity {
		return this.translateOnAxis(Y_VECTOR, distance);
	}

	translateZ(distance: number): Entity {
		return this.translateOnAxis(Z_VECTOR, distance);
	}

	resetRotation(): void {
		quat.identity(this._quaternion);
	}

	rotateX(rad: number): void {
		quat.rotateX(this._quaternion, this._quaternion, rad);
		this.lockRotation = true;
	}

	rotateY(rad: number): void {
		quat.rotateY(this._quaternion, this._quaternion, rad);
		this.lockRotation = true;
	}

	rotateZ(rad: number): void {
		quat.rotateZ(this._quaternion, this._quaternion, rad);
		this.lockRotation = true;
	}

	rotateGlobalX(rad: number): void {
		quat.rotateX(tempQuat, IDENTITY_QUAT, rad);
		quat.mul(this._quaternion, tempQuat, this._quaternion);
		this.lockRotation = true;
	}

	rotateGlobalY(rad: number): void {
		quat.rotateY(tempQuat, IDENTITY_QUAT, rad);
		quat.mul(this._quaternion, tempQuat, this._quaternion);
		this.lockRotation = true;
	}

	rotateGlobalZ(rad: number): void {
		quat.rotateZ(tempQuat, IDENTITY_QUAT, rad);
		quat.mul(this._quaternion, tempQuat, this._quaternion);
		this.lockRotation = true;
	}

	/**
	 * Makes this object look at the specified location.
	 *
	 * @param {Float32Array(3)} target Point in space to look at.
	 *
	 * @return {void}.
	 */
	lookAt(target: vec3, upVector?: vec3): void {
		const parent = this._parent;
		mat4.lookAt(tempMat4, this._position, target, upVector ?? _upVector);
		mat4.getRotation(tempQuat, tempMat4);
		quat.invert(tempQuat, tempQuat);

		if (parent) {
			quat.conjugate(tempQuat2, parent._quaternion);
			quat.mul(tempQuat, tempQuat2, tempQuat);
		}
		this.setOrientation(tempQuat);
	}

	getRenderableList(): Set<Entity> {
		const meshList = new Set<Entity>();
		const treated = new WeakSet<Entity>();

		// eslint-disable-next-line @typescript-eslint/no-this-alias
		let currentEntity: Entity | undefined = this;
		const objectStack: Entity[] = [];

		while (currentEntity) {
			if (currentEntity.isRenderable && (currentEntity.isVisible() !== false)) {
				meshList.add(currentEntity);
			}
			for (const child of currentEntity.#children) {
				if (!treated.has(child)) {
					objectStack.push(child);
					treated.add(child);
				}
			}
			currentEntity = objectStack.shift();
		}
		return meshList;
	}

	showOutline(show: boolean, color?: vec4): void {
		if (show) {
			this.drawOutline = true;
			this.materialsParams.drawOutline = true;
			if (color) {
				this.materialsParams.outlineColor = color;
			}
		} else {
			this.drawOutline = false;
			this.materialsParams.drawOutline = false;
		}
	}

	getAllChilds(includeSelf: boolean): Set<Entity> {
		const ws = new WeakSet<Entity>();
		const childs = new Set<Entity>();
		const objectStack: Entity[] = [];

		// eslint-disable-next-line @typescript-eslint/no-this-alias
		let currentEntity: Entity | undefined = this;
		if (includeSelf) {
			childs.add(this);
		}

		while (currentEntity) {
			for (const child of currentEntity.#children) {
				if (!ws.has(child)) {
					objectStack.push(child);
					childs.add(child);
					ws.add(child);
				}
			}
			currentEntity = objectStack.shift();
		}
		return childs;
	}

	getBoundsModelSpace(min = vec3.create(), max = vec3.create()): void {
		//TODO: deprecate
		if (this.#children.size > 0) {
			min[0] = Infinity;
			min[1] = Infinity;
			min[2] = Infinity;
			max[0] = -Infinity;
			max[1] = -Infinity;
			max[2] = -Infinity;
			for (const child of this.#children) {
				child.getBoundsModelSpace(tempVec3_1, tempVec3_2);
				vec3.min(min, min, tempVec3_1);
				vec3.max(max, max, tempVec3_2);
			}
		} else {
			min[0] = 0;
			min[1] = 0;
			min[2] = 0;
			max[0] = 0;
			max[1] = 0;
			max[2] = 0;
		}
	}

	getBoundingBox(boundingBox = new BoundingBox()): BoundingBox {
		boundingBox.reset();
		const childBoundingBox = new BoundingBox();
		for (const child of this.#children) {
			if (child.isVisible()) {
				boundingBox.addBoundingBox(child.getBoundingBox(childBoundingBox));
			}
		}
		return boundingBox;
	}

	getParentModel(): Entity | null {
		return this._parent?.getParentModel() ?? null;
	}

	getChildList(type?: string): Set<Entity> {
		const ws = new WeakSet<Entity>();
		const childs = new Set<Entity>();
		const objectStack: Entity[] = [];

		// eslint-disable-next-line @typescript-eslint/no-this-alias
		let currentEntity: Entity | undefined = this;
		while (currentEntity) {
			for (const child of currentEntity.#children) {
				if (!ws.has(child) && child.enumerable) {
					objectStack.push(child);
					ws.add(child);
				}
			}
			if (type === undefined || currentEntity.is(type)) {
				childs.add(currentEntity);
			}
			currentEntity = objectStack.shift();
		}
		return childs;
	}

	forEach(callback: (ent: Entity) => void): void {
		callback(this);
		for (const child of this.#children) {
			child.forEach(callback);
		}
	}

	forEachVisible(callback: (ent: Entity) => void): void {
		if (this.#visible) {
			callback(this);
			for (const child of this.#children) {
				child.forEach(callback);
			}
		}
	}

	forEachParent(callback: (ent: Entity) => void): void {
		const parent = this._parent;
		if (parent) {
			callback(parent);
			parent.forEachParent(callback);
		}
	}

	setupPickingId(): void {
		const pickingId = ++incrementalPickingId;
		pickList.set(pickingId, this);
		this.#pickingColor = vec3.fromValues(((pickingId >> 16) & 0xFF) / 255.0, ((pickingId >> 8) & 0xFF) / 255.0, ((pickingId >> 0) & 0xFF) / 255.0);
	}

	get pickingColor(): vec3 | null {
		return this.#pickingColor ?? this._parent?.pickingColor ?? null;
	}

	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	update(scene: Scene, camera: Camera, delta: number): void {//TODO: set abstract
	}

	set castShadow(castShadow: boolean | undefined) {
		this.#castShadow = castShadow;
	}

	get castShadow(): boolean | undefined {
		if (this.#castShadow === undefined) {
			return this._parent ? this._parent.castShadow : true;
		} else {
			return this.#castShadow;
		}
	}

	toggleCastShadow(): void {
		if (this.#castShadow === undefined) {
			if (this.castShadow) {
				this.castShadow = false;
			} else {
				this.castShadow = true;
			}
		} else if (this.#castShadow === true) {
			if (this._parent?.castShadow) {
				this.castShadow = false;
			} else {
				this.castShadow = undefined;
			}
		} else {
			if (this._parent?.castShadow) {
				this.castShadow = undefined;
			} else {
				this.castShadow = true;
			}
		}
	}

	set receiveShadow(receiveShadow: boolean | undefined) {
		this.#receiveShadow = receiveShadow;
	}

	get receiveShadow(): boolean {
		if (this.#receiveShadow === undefined) {
			return this._parent ? this._parent.receiveShadow : true;
		} else {
			return this.#receiveShadow;
		}
	}

	toggleReceiveShadow(): void {
		if (this.#receiveShadow === undefined) {
			if (this.receiveShadow) {
				this.receiveShadow = false;
			} else {
				this.receiveShadow = true;
			}
		} else if (this.#receiveShadow === true) {
			if (this._parent?.receiveShadow) {
				this.receiveShadow = false;
			} else {
				this.receiveShadow = undefined;
			}
		} else {
			if (this._parent?.receiveShadow) {
				this.receiveShadow = undefined;
			} else {
				this.receiveShadow = true;
			}
		}
	}

	set serializable(serializable) {
		this.#serializable = serializable;
	}

	get serializable(): boolean {
		return this.#serializable;
	}

	set hideInExplorer(hideInExplorer) {
		this.#hideInExplorer = hideInExplorer;
	}

	get hideInExplorer(): boolean {
		return this.#hideInExplorer;
	}

	buildContextMenu(): HarmonyMenuItemsDict {
		return buildContextMenu(new Set([this]));
	}

	buildContextMenuMultiple(entities: Set<Entity>): HarmonyMenuItemsDict {
		return buildContextMenu(entities);
	}

	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	raycast(raycaster: Raycaster, intersections: Intersection[]): void {//TODO: set abstract
		//throw new Error('override me');
	}

	setWireframe(wireframe: number, recursive = true): void {
		this.wireframe = wireframe;
		if (recursive) {
			for (const child of this.#children) {
				child.setWireframe(wireframe, recursive);
			}
		}
	}

	set wireframe(wireframe: number | undefined) {
		this.#wireframe = wireframe;
	}

	get wireframe(): number {
		return this.#wireframe ?? this._parent?.wireframe ?? 0;
	}

	get children(): Set<Entity> {
		return this.#children;
	}

	toggleWireframe(): void {
		if (this.#wireframe === undefined) {
			switch (this.wireframe) {
				case 0:
					this.wireframe = 1;
					break;
				case 1:
					this.wireframe = 2;
					break;
				case 2:
					this.wireframe = 0;
					break;
			}
		} else {
			//switch (this._parent?.wireframe) {
			let target
			switch (this.wireframe) {
				case 0:
					target = 1;
					break;
				case 1:
					target = 2;
					break;
				case 2:
					target = 0;
					break;
			}
			if (this._parent?.wireframe === target) {
				this.wireframe = undefined;
			} else {
				this.wireframe = target;
			}
		}
	}

	dispose(): void {
		this.remove();
		EntityObserver.entityDeleted(this);
	}

	replaceMaterial(material: Material, recursive = true): void {
		if (recursive) {
			for (const child of this.#children) {
				child.replaceMaterial(material, recursive);
			}
		}
	}

	resetMaterial(recursive = true): void {
		if (recursive) {
			for (const child of this.#children) {
				child.resetMaterial(recursive);
			}
		}
	}

	setAttribute(attributeName: string, attributeValue: any): void {
		const oldValue = this.#attributes.get(attributeName);
		this.#attributes.set(attributeName, attributeValue);

		EntityObserver.attributeChanged(this, attributeName, oldValue, attributeValue);
		this.#propagate();
	}

	getAttribute(attributeName: string, inherited = true): any {
		if (this.#attributes.has(attributeName)) {
			return this.#attributes.get(attributeName);
		}

		if (inherited && this._parent) {
			return this._parent.getAttribute(attributeName, inherited);
		}
	}

	#propagate(): void {
		this.propagate();
		for (const child of this.#children) {
			child.#propagate();
		}
	}

	propagate(): void {//TODO: set abstract
	}

	copy(source: Entity): void {
		//TODO: should we copy world pos / quat ?
		vec3.copy(this._position, source._position);
		quat.copy(this._quaternion, source._quaternion);
		vec3.copy(this._scale, source._scale);
	}

	getProperty(name: string): Property | undefined {
		return this.properties.get(name);
	}

	getPropertyValue(name: string): PropertyValues | undefined {
		return this.properties.get(name)?.value;
	}

	setProperty(name: string, value: Property): void {
		return this.properties.set(name, value);
	}

	setLayer(layer?: number): void {
		if (Number.isNaN(Number(layer))) {
			this.#layer = undefined;
		} else {
			this.#layer = clamp(layer!, 0, LAYER_MAX);
		}
	}

	getLayer(): number | undefined {
		if (this.#layer === undefined) {
			return this._parent?.getLayer() ?? undefined;
		} else {
			return this.#layer;
		}
	}

	setMaterialParam(name: string, value: DynamicParam): void {
		this.materialsParams[name] = value;
	}

	toJSON(): JSONObject {
		const children: any[] = [];
		for (const child of this.#children) {
			if (child.#serializable) {
				children.push(child.toJSON());
			}
		}

		const json: any = {
			constructor: (this.constructor as typeof Entity).getEntityName(),
			id: this.id,
			name: this.name
		};
		if (this.#visible !== undefined) {
			json.visible = this.#visible ? true : false;
		}
		if (!vec3.exactEquals(this._position, IDENTITY_VEC3)) {
			json.position = this.getPosition();
		}
		if (!quat.exactEquals(this._quaternion, IDENTITY_QUAT)) {
			json.quaternion = this.getOrientation();
		}
		if (!vec3.exactEquals(this._scale, UNITY_VEC3)) {
			json.scale = this.getScale();
		}
		if (this.#castShadow !== undefined) {
			json.castshadow = this.#castShadow ? true : false;
		}
		if (this.#receiveShadow !== undefined) {
			json.receiveshadow = this.#receiveShadow ? true : false;
		}
		if (this.#hideInExplorer) {
			json.hideinexplorer = true;
		}
		if (this.materialsParams && Object.keys(this.materialsParams).length) {
			json.materialsparams = this.materialsParams;
		}
		if (children.length) {
			json.children = children;
		}
		if (this.wireframe !== undefined) {
			json.wireframe = this.wireframe;
		}
		if (this.#layer !== undefined) {
			json.layer = this.#layer;
		}
		return json;
	}

	// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/require-await
	static async constructFromJSON(json: JSONObject, entities: Map<string, Entity | Material>, loadedPromise: Promise<void>): Promise<Entity | null> {
		const entity = new Entity({ name: json.name as string });
		entity.fromJSON(json);
		return entity;
	}

	async createChild(entityName: string, parameters: any): Promise<Entity | null> {
		const entity = await JSONLoader.fromJSON({
			constructor: entityName,
			...parameters,
		}) as Entity | null;

		if (entity) {
			this.addChild(entity);
			return entity;
		}
		return null
	}

	fromJSON(json: JSONObject): void {
		this.id = json.id as string ?? generateRandomUUID();
		this.#name = (json.name as string) ?? '';
		this.#visible = json.visible as boolean;
		if (json.position) {
			this.setPosition(json.position as vec3);
		}
		if (json.quaternion) {
			this.setOrientation(json.quaternion as quat);
		}
		if (json.scale) {
			this.setScale(json.scale as vec3);
		}
		this.castShadow = json.castshadow as boolean;
		this.receiveShadow = json.receiveshadow as boolean;
		this.materialsParams = json.materialsparams as DynamicParams;
		this.#hideInExplorer = json.hideinexplorer as boolean ?? false;
		this.wireframe = json.wireframe as number;
		this.#layer = json.layer as number;
	}

	static getEntityName(): string {
		return 'Entity';
	}

	is(s: string): boolean {
		return s == 'Entity';
	}
}
registerEntity(Entity);

function buildContextMenu(entities: Set<Entity>): HarmonyMenuItemsDict {
	const one = entities.size === 1;
	let ent: Entity | undefined;
	if (one) {
		ent = entities.entries().next().value?.[0];
	}

	const menu = {
		visibility: { i18n: '#visibility', selected: ent?.isVisible(), f: (): void => entities.forEach((entity: Entity) => entity.toggleVisibility()) },

		remove: { i18n: '#remove', f: (): void => entities.forEach((entity: Entity) => entity.remove()) },
		destroy: { i18n: '#destroy', f: (): void => entities.forEach((entity: Entity) => entity.dispose()) },
		remove_more: {
			i18n: '#remove_more', submenu: [
				{ i18n: '#remove_this', f: (): void => entities.forEach((entity: Entity) => entity.removeThis()) },
				{ i18n: '#remove_childs', f: (): void => entities.forEach((entity: Entity) => entity.removeChildren()) },
				{ i18n: '#remove_siblings', f: (): void => entities.forEach((entity: Entity) => entity.removeSiblings()) },
				{ i18n: '#remove_similar_siblings', f: (): void => entities.forEach((entity: Entity) => entity.removeSimilarSiblings()) },
			]
		},
		...(one) && { name: { i18n: '#name', f: (): void => { const n = promptI18n('#name', ent!.name); if (n !== null) { ent!.name = n; } } } },
		...(one) && { add: { i18n: '#add', submenu: Entity.addSubMenu } },
		entitynull_1: null,
		position: { i18n: '#position', f: (): void => { const v = promptI18n('#position', ent?.getPosition().join(' ')); if (v !== null) { entities.forEach((entity: Entity) => { entity.lockPos = true; entity.setPosition(stringToVec3(v)); }) } } },
		translate: { i18n: '#translate', f: (): void => { const t = promptI18n('#translate', '0 0 0'); if (t !== null) { entities.forEach((entity: Entity) => { entity.lockPos = true; entity.translate(stringToVec3(t)); }) } } },
		reset_position: { i18n: '#reset_position', f: (): void => entities.forEach((entity: Entity) => entity.setPosition(IDENTITY_VEC3)) },
		entitynull_2: null,
		local_orientation: { i18n: '#local_orientation', f: (): void => { const v = promptI18n('#local_orientation', ent?.getOrientation().join(' ')); if (v !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.setOrientation(stringToQuat(v)); }) } } },
		global_orientation: { i18n: '#global_orientation', f: (): void => { const v = promptI18n('#global_orientation', ent?.getWorldOrientation().join(' ')); if (v !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.setWorldOrientation(stringToQuat(v)); }) } } },
		rotate: {
			i18n: '#rotate', submenu: [
				{ i18n: '#rotate_x_global', f: (): void => { const r = Number(promptI18n('#rotate_x_global', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateGlobalX(r * DEG_TO_RAD); }) } } },
				{ i18n: '#rotate_y_global', f: (): void => { const r = Number(promptI18n('#rotate_y_global', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateGlobalY(r * DEG_TO_RAD); }) } } },
				{ i18n: '#rotate_z_global', f: (): void => { const r = Number(promptI18n('#rotate_z_global', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateGlobalZ(r * DEG_TO_RAD); }) } } },
				{ i18n: '#rotate_x', f: (): void => { const r = Number(promptI18n('#rotate_x', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateX(r * DEG_TO_RAD); }) } } },
				{ i18n: '#rotate_y', f: (): void => { const r = Number(promptI18n('#rotate_y', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateY(r * DEG_TO_RAD); }) } } },
				{ i18n: '#rotate_z', f: (): void => { const r = Number(promptI18n('#rotate_z', '0')); if (r !== null) { entities.forEach((entity: Entity) => { entity.lockRot = true; entity.rotateZ(r * DEG_TO_RAD); }) } } },
			]
		},
		reset_orientation: { i18n: '#reset_local_orientation', f: (): void => entities.forEach((entity: Entity) => entity.setOrientation(IDENTITY_QUAT)) },
		reset_global_orientation: { i18n: '#reset_global_orientation', f: (): void => entities.forEach((entity: Entity) => entity.setWorldOrientation(IDENTITY_QUAT)) },
		entitynull_3: null,
		scale: {
			i18n: '#scale', f: (): void => {
				const s = promptI18n('#scale', ent?.getScale().join(' '));
				if (s !== null) {
					const arr = s.split(' ');
					entities.forEach((entity: Entity) => {
						if (arr.length === 3) {
							entity.setScale(vec3.set(tempVec3_1, Number(arr[0]), Number(arr[1]), Number(arr[2])));
						} else if (arr.length === 1) {
							entity.setScale(Number(arr[0]));
						}
					});
				}
			}
		},
		reset_scale: { i18n: '#reset_scale', f: (): void => entities.forEach((entity: Entity) => { entity.setScale(UNITY_VEC3) }) },
		entitynull_4: null,
		wireframe: { i18n: '#wireframe', selected: (ent?.wireframe ?? 0) > 0, f: (): void => entities.forEach((entity: Entity) => entity.toggleWireframe()) },
		cast_shadows: { i18n: '#cast_shadows', selected: ent?.castShadow, f: (): void => entities.forEach((entity: Entity) => entity.toggleCastShadow()) },
		receive_shadows: { i18n: '#receive_shadows', selected: ent?.receiveShadow, f: (): void => entities.forEach((entity: Entity) => entity.toggleReceiveShadow()) },
		material: { i18n: '#material', submenu: {} },
	};

	if (one) {
		Object.assign(menu.material.submenu, {
			entitynull_5: null,
			edit_material: { i18n: '#edit_material', f: (): void => Entity.editMaterial(ent!) }
		})
	}

	return menu;
}
