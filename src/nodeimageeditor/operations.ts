import { Node } from './node';
import { NodeImageEditor } from './nodeimageeditor';

const operations = new Map<string, typeof Node>();

export function registerOperation(name: string, ope: typeof Node): void {
	operations.set(name, ope);
}

export function getOperation(name: string, editor: NodeImageEditor, params?: any): Node | null {
	const ope = operations.get(name);
	if (!ope) {
		console.warn('Unknown operation : ' + name);
		return null;
	}
	// eslint-disable-next-line @typescript-eslint/no-unsafe-call
	return new (ope as any)(editor, params);
}
