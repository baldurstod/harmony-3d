import { registerEntity } from './entities';
import { Entity, EntityParameters } from './entity';

export type SceneNodeParameters = EntityParameters & {
	entity?: Entity,
};

export class SceneNode extends Entity {
	entity: Entity | null;
	isSceneNode = true as const;

	constructor(params?: SceneNodeParameters) {
		super(params);
		this.entity = params?.entity ?? null;
	}

	static override getEntityName(): string {
		return 'Scene node';
	}
}
registerEntity(SceneNode);
