import { Entity } from '../entities/entity';
import { SkeletonHelper } from '../objects/export';
import { Manipulator } from '../objects/helpers/manipulator';
import { registerEntity } from './entities';

export class KeepOnlyLastChild extends Entity {
	addChild(child: Entity): Entity {
		if (!(child instanceof Manipulator) && !(child instanceof SkeletonHelper)) {
			this.removeChildren();
		}
		return super.addChild(child) as Entity;
	}

	static override getEntityName(): string {
		return 'Keep only last child';
	}
}
registerEntity(KeepOnlyLastChild);
