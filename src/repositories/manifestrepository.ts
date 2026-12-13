import { getLoader } from '../loaders/loaderfactory';
import { Source1PcfLoader } from '../sourceengine/export';
import { SourcePCF } from '../sourceengine/source1/loaders/sourcepcf';
import { OverrideRepository } from './overriderepository';
import { Repository, RepositoryArrayBufferResponse, RepositoryBlobResponse, RepositoryError, RepositoryFileListResponse, RepositoryFileResponse, RepositoryHasFileResponse, RepositoryJsonResponse, RepositoryProperty, RepositoryTextResponse } from './repository';

export class ManifestRepository implements Repository {
	readonly properties = new Map<string, RepositoryProperty>();
	readonly #base: OverrideRepository;
	active = true;

	constructor(base: Repository) {
		this.#base = new OverrideRepository(base);
	}

	get name(): string {
		return this.#base.name;
	}

	async getFile(filename: string): Promise<RepositoryFileResponse> {
		if (!this.active) {
			return { error: RepositoryError.RepoInactive };
		}
		return this.#base.getFile(filename);
	}

	async getFileAsArrayBuffer(filename: string): Promise<RepositoryArrayBufferResponse> {
		if (!this.active) {
			return { error: RepositoryError.RepoInactive };
		}
		return this.#base.getFileAsArrayBuffer(filename);
	}

	async getFileAsText(filename: string): Promise<RepositoryTextResponse> {
		if (!this.active) {
			return { error: RepositoryError.RepoInactive };
		}
		return this.#base.getFileAsText(filename);
	}

	async getFileAsBlob(filename: string): Promise<RepositoryBlobResponse> {
		if (!this.active) {
			return { error: RepositoryError.RepoInactive };
		}
		return this.#base.getFileAsBlob(filename);
	}

	async getFileAsJson(filename: string): Promise<RepositoryJsonResponse> {
		if (!this.active) {
			return { error: RepositoryError.RepoInactive };
		}
		return this.#base.getFileAsJson(filename);
	}

	async getFileList(): Promise<RepositoryFileListResponse> {
		return this.#base.getFileList();
	}

	async hasFile(path: string): Promise<RepositoryHasFileResponse> {
		return this.#base.hasFile(path);
	}

	async generateModelManifest(name = 'models_manifest.json'): Promise<RepositoryError | null> {
		const response = await this.#base.getFileList();
		if (response.error) {
			return response.error;
		}

		const json = response.root!.toJSON();

		void this.#base.overrideFile(name, new File([JSON.stringify(json)], name));

		return null;
	}

	async generateParticlesManifest(filename = 'particles/manifest.json'): Promise<RepositoryError | null> {
		const response = await this.#base.getFileList();
		if (response.error) {
			return response.error;
		}

		const files = response.root!.getAllChilds({ extension: 'pcf', directories: false });

		const manifestFiles = [];
		for (const file of files) {
			const pcfLoader = getLoader('Source1PcfLoader') as typeof Source1PcfLoader;
			const pcf = await new pcfLoader().load(this.name, file.getFullName()) as SourcePCF;

			const systems: string[] = [];
			for (const name in pcf.systems) {
				systems.push(name);
			}

			manifestFiles.push({
				name: file.getName(),
				particlesystemdefinitions: systems,
			});
		}
		void this.#base.overrideFile(filename, new File([JSON.stringify({ files: manifestFiles })], filename));

		return null;
	}
}
