import { errorOnce } from 'harmony-utils';
import { Proxy } from './proxy';

/**
 * Proxy manager
 */
export class ProxyManager {
	static #proxyList = new Map<string, typeof Proxy | null>();
	//: Record<string, typeof Proxy | null> = {};//TODO: turn into map

	static getProxy(proxyName: string): Proxy | null {
		if (!proxyName) {
			return null;
		}
		proxyName = proxyName.toLowerCase();
		const proxy = this.#proxyList.get(proxyName);
		if (!proxy) {
			if (proxy === undefined) {
				errorOnce('Proxy no found: ' + proxyName);
			}
			return null;
		}
		return new proxy();
	}

	static registerProxy(proxyName: string, proxyClass: typeof Proxy | null): void {
		const name = proxyName.toLowerCase();

		this.#proxyList.set(name, proxyClass);
	}
}

// This proxy seems to do nothing unless dev convars are enabled
ProxyManager.registerProxy('StatTrakIcon', null);
