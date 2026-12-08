import { vec2, vec3 } from 'gl-matrix';
import { Float32BufferAttribute, Uint32BufferAttribute } from '../geometry/bufferattribute';
import { BufferGeometry } from '../geometry/buffergeometry';
import { Curve } from '../math/curves/curve';
import { Shape } from '../misc/shape';
import { ShapeUtils } from '../misc/shapeutils';

type ExtrudeGeometryParameters = {
	depth?: number;
	bevelThickness?: number;
	bevelSize?: number;
	bevelOffset?: number;
	bevelSegments?: number;
	curveSegments?: number;
	bevelEnabled?: boolean;
	steps?: number;
	uvGenerator?: UVGenerator/*TODO: fix type*/;
	extrudePath?: Curve;
};

class ExtrudeGeometry extends BufferGeometry {
	parameters?: {
		shapes: Shape[],
		options: ExtrudeGeometryParameters
	};

	createGeometry(shapes: Shape[], options: ExtrudeGeometryParameters): void {

		this.parameters = {
			shapes: shapes,
			options: options
		};

		shapes = Array.isArray(shapes) ? shapes : [shapes];

		// eslint-disable-next-line @typescript-eslint/no-this-alias
		const scope = this;

		const indicesArray: number[] = [];
		const verticesArray: number[] = [];
		const normalArray: number[] = [];
		const uvArray: number[] = [];

		for (let i = 0, l = shapes.length; i < l; i++) {
			addShape(shapes[i]!);
		}

		// build geometry
		this.setIndex(new Uint32BufferAttribute(indicesArray, 1, 'index'));
		this.setAttribute('aVertexPosition', new Float32BufferAttribute(verticesArray, 3, 'position'));
		this.setAttribute('aVertexNormal', new Float32BufferAttribute(normalArray, 3, 'normal'));
		this.setAttribute('aTextureCoord', new Float32BufferAttribute(uvArray, 2, 'texCoord'));
		this.count = indicesArray.length;

		this.computeVertexNormals();

		// functions

		function addShape(shape: Shape): void {

			const placeholder: number[] = [];
			const startIndex = verticesArray.length / 3;

			// options

			const curveSegments = options.curveSegments ?? 12;
			const steps = options.steps ?? 1;
			const depth = options.depth ?? 100;

			const bevelEnabled = options.bevelEnabled ?? true;
			let bevelThickness = options.bevelThickness ?? 6;
			let bevelSize = options.bevelSize ?? bevelThickness - 2;
			let bevelOffset = options.bevelOffset ?? 0;
			let bevelSegments = options.bevelSegments ?? 3;

			//const extrudePath = options.extrudePath;

			const uvgen = options.uvGenerator ?? WorldUVGenerator;

			//

			//let extrudePts;
			const extrudeByPath = false;
			//let splineTube, binormal, normal, position2;

			// TODO
			/*
			if (extrudePath) {

				extrudePts = extrudePath.getSpacedPoints(steps);

				extrudeByPath = true;
				bevelEnabled = false; // bevels not supported for path extrusion

				// SETUP TNB variables

				// TODO1 - have a .isClosed in spline?

				splineTube = extrudePath.computeFrenetFrames(steps, false);

				// console.log(splineTube, 'splineTube', splineTube.normals.length, 'steps', steps, 'extrudePts', extrudePts.length);

				binormal = vec3.create();
				normal = vec3.create();
				position2 = vec3.create();

			}
			*/

			// Safeguards if bevels are not enabled

			if (!bevelEnabled) {

				bevelSegments = 0;
				bevelThickness = 0;
				bevelSize = 0;
				bevelOffset = 0;

			}

			// Variables initialization

			const shapePoints = shape.extractPoints(curveSegments);

			let vertices = shapePoints.shape;
			const holes = shapePoints.holes;

			const reverse = !ShapeUtils.isClockWise(vertices);

			if (reverse) {

				vertices = vertices.reverse();

				// Maybe we should also check if holes are in the opposite direction, just to be safe ...

				for (let h = 0, hl = holes.length; h < hl; h++) {

					const ahole = holes[h]!;

					if (ShapeUtils.isClockWise(ahole)) {

						holes[h] = ahole.reverse();

					}

				}

			}


			const faces = ShapeUtils.triangulateShape(vertices, holes);

			/* Vertices */

			const contour = vertices; // vertices has all points but contour has only points of circumference

			for (let h = 0, hl = holes.length; h < hl; h++) {

				const ahole = holes[h]!;

				vertices = vertices.concat(ahole);

			}


			function scalePt2(pt: vec2, vec: vec2, size: number): vec2 {
				return vec2.scaleAndAdd(vec2.create(), pt, vec, size);
			}

			const vlen = vertices.length, flen = faces.length;


			// Find directions for point movement


			function getBevelVec(inPt: vec3, inPrev: vec3, inNext: vec3): vec2 {

				// computes for inPt the corresponding point inPt' on a new contour
				//   shifted by 1 unit (length of normalized vector) to the left
				// if we walk along contour clockwise, this new contour is outside the old one
				//
				// inPt' is the intersection of the two lines parallel to the two
				//  adjacent edges of inPt at a distance of 1 unit on the left side.

				let v_trans_x, v_trans_y, shrink_by; // resulting translation vector for inPt

				// good reading for geometry algorithms (here: line-line intersection)
				// http://geomalgorithms.com/a05-_intersect-1.html

				const v_prev_x = inPt[0] - inPrev[0],
					v_prev_y = inPt[1] - inPrev[1];
				const v_next_x = inNext[0] - inPt[0],
					v_next_y = inNext[1] - inPt[1];

				const v_prev_lensq = (v_prev_x * v_prev_x + v_prev_y * v_prev_y);

				// check for collinear edges
				const collinear0 = (v_prev_x * v_next_y - v_prev_y * v_next_x);

				if (Math.abs(collinear0) > Number.EPSILON) {

					// not collinear

					// length of vectors for normalizing

					const v_prev_len = Math.sqrt(v_prev_lensq);
					const v_next_len = Math.sqrt(v_next_x * v_next_x + v_next_y * v_next_y);

					// shift adjacent points by unit vectors to the left

					const ptPrevShift_x = (inPrev[0] - v_prev_y / v_prev_len);
					const ptPrevShift_y = (inPrev[1] + v_prev_x / v_prev_len);

					const ptNextShift_x = (inNext[0] - v_next_y / v_next_len);
					const ptNextShift_y = (inNext[1] + v_next_x / v_next_len);

					// scaling factor for v_prev to intersection point

					const sf = ((ptNextShift_x - ptPrevShift_x) * v_next_y -
						(ptNextShift_y - ptPrevShift_y) * v_next_x) /
						(v_prev_x * v_next_y - v_prev_y * v_next_x);

					// vector from inPt to intersection point

					v_trans_x = (ptPrevShift_x + v_prev_x * sf - inPt[0]);
					v_trans_y = (ptPrevShift_y + v_prev_y * sf - inPt[1]);

					// Don't normalize!, otherwise sharp corners become ugly
					//  but prevent crazy spikes
					const v_trans_lensq = (v_trans_x * v_trans_x + v_trans_y * v_trans_y);
					if (v_trans_lensq <= 2) {

						return vec2.fromValues(v_trans_x, v_trans_y);

					} else {

						shrink_by = Math.sqrt(v_trans_lensq / 2);

					}

				} else {

					// handle special case of collinear edges

					let direction_eq = false; // assumes: opposite

					if (v_prev_x > Number.EPSILON) {

						if (v_next_x > Number.EPSILON) {

							direction_eq = true;

						}

					} else {

						if (v_prev_x < - Number.EPSILON) {

							if (v_next_x < - Number.EPSILON) {

								direction_eq = true;

							}

						} else {

							if (Math.sign(v_prev_y) === Math.sign(v_next_y)) {

								direction_eq = true;

							}

						}

					}

					if (direction_eq) {

						// console.log("Warning: lines are a straight sequence");
						v_trans_x = - v_prev_y;
						v_trans_y = v_prev_x;
						shrink_by = Math.sqrt(v_prev_lensq);

					} else {

						// console.log("Warning: lines are a straight spike");
						v_trans_x = v_prev_x;
						v_trans_y = v_prev_y;
						shrink_by = Math.sqrt(v_prev_lensq / 2);

					}

				}

				return vec2.fromValues(v_trans_x / shrink_by, v_trans_y / shrink_by);

			}


			const contourMovements = [];

			for (let i = 0, il = contour.length, j = il - 1, k = i + 1; i < il; i++, j++, k++) {

				if (j === il) j = 0;
				if (k === il) k = 0;

				//  (j)---(i)---(k)
				// console.log('i,j,k', i, j , k)

				contourMovements[i] = getBevelVec(contour[i]!, contour[j]!, contour[k]!);
			}

			const holesMovements = [];
			let oneHoleMovements: vec2[], verticesMovements: vec2[] = contourMovements.concat();

			for (let h = 0, hl = holes.length; h < hl; h++) {

				const ahole = holes[h]!;

				oneHoleMovements = [];

				for (let i = 0, il = ahole.length, j = il - 1, k = i + 1; i < il; i++, j++, k++) {

					if (j === il) j = 0;
					if (k === il) k = 0;

					//  (j)---(i)---(k)
					oneHoleMovements[i] = getBevelVec(ahole[i]!, ahole[j]!, ahole[k]!);

				}

				holesMovements.push(oneHoleMovements);
				verticesMovements = verticesMovements.concat(oneHoleMovements);

			}


			// Loop bevelSegments, 1 for the front, 1 for the back

			for (let b = 0; b < bevelSegments; b++) {

				//for ( b = bevelSegments; b > 0; b -- ) {

				const t = b / bevelSegments;
				const z = bevelThickness * Math.cos(t * Math.PI / 2);
				const bs = bevelSize * Math.sin(t * Math.PI / 2) + bevelOffset;

				// contract shape

				for (let i = 0, il = contour.length; i < il; i++) {

					const vert = scalePt2(contour[i] as vec2, contourMovements[i]!, bs);

					v(vert[0], vert[1], - z);

				}

				// expand holes

				for (let h = 0, hl = holes.length; h < hl; h++) {

					const ahole = holes[h]!;
					oneHoleMovements = holesMovements[h]!;

					for (let i = 0, il = ahole.length; i < il; i++) {

						const vert = scalePt2(ahole[i] as vec2, oneHoleMovements[i]!, bs);

						v(vert[0], vert[1], - z);

					}

				}

			}

			const bs = bevelSize + bevelOffset;

			// Back facing vertices

			for (let i = 0; i < vlen; i++) {

				const vert = bevelEnabled ? scalePt2(vertices[i] as vec2, verticesMovements[i]!, bs) : vertices[i] as vec2;

				if (!extrudeByPath) {

					v(vert[0], vert[1], 0);

				} else {

					// TODO
					/*
					// v( vert[0], vert[1] + extrudePts[ 0 ][1], extrudePts[ 0 ][2] );

					normal.copy(splineTube.normals[0]).multiplyScalar(vert[0]);
					binormal.copy(splineTube.binormals[0]).multiplyScalar(vert[1]);

					position2.copy(extrudePts[0]).add(normal).add(binormal);

					v(position2[0], position2[1], position2[2]);
					*/
				}

			}

			// Add stepped vertices...
			// Including front facing vertices

			for (let s = 1; s <= steps; s++) {

				for (let i = 0; i < vlen; i++) {

					const vert = bevelEnabled ? scalePt2(vertices[i] as vec2, verticesMovements[i]!, bs) : vertices[i] as vec2;

					if (!extrudeByPath) {
						v(vert[0], vert[1], depth / steps * s);
					} else {
						// v( vert[0], vert[1] + extrudePts[ s - 1 ][1], extrudePts[ s - 1 ][2] );
						// TODO
						/*
						normal.copy(splineTube.normals[s]).multiplyScalar(vert[0]);
						binormal.copy(splineTube.binormals[s]).multiplyScalar(vert[1]);

						position2.copy(extrudePts[s]).add(normal).add(binormal);

						v(position2[0], position2[1], position2[2]);
						*/
					}
				}
			}


			// Add bevel segments planes

			//for ( b = 1; b <= bevelSegments; b ++ ) {
			for (let b = bevelSegments - 1; b >= 0; b--) {

				const t = b / bevelSegments;
				const z = bevelThickness * Math.cos(t * Math.PI / 2);
				const bs = bevelSize * Math.sin(t * Math.PI / 2) + bevelOffset;

				// contract shape

				for (let i = 0, il = contour.length; i < il; i++) {

					const vert = scalePt2(contour[i] as vec2, contourMovements[i]!, bs);
					v(vert[0], vert[1], depth + z);

				}

				// expand holes

				for (let h = 0, hl = holes.length; h < hl; h++) {

					const ahole = holes[h]!;
					oneHoleMovements = holesMovements[h]!;

					for (let i = 0, il = ahole.length; i < il; i++) {

						const vert = scalePt2(ahole[i] as vec2, oneHoleMovements[i]!, bs);

						if (!extrudeByPath) {

							v(vert[0], vert[1], depth + z);

						} else {
							// TODO
							//v(vert[0], vert[1] + extrudePts[steps - 1][1], extrudePts[steps - 1][2] + z);
						}

					}

				}

			}

			/* Faces */

			// Top and bottom faces

			buildLidFaces();

			// Sides faces

			buildSideFaces();


			/////  Internal functions

			function buildLidFaces(): void {

				//const start = verticesArray.length / 3;

				if (bevelEnabled) {

					let layer = 0; // steps + 1
					let offset = vlen * layer;

					// Bottom faces

					for (let i = 0; i < flen; i++) {

						const face = faces[i]!;
						f3(face[2] + offset, face[1] + offset, face[0] + offset);

					}

					layer = steps + bevelSegments * 2;
					offset = vlen * layer;

					// Top faces

					for (let i = 0; i < flen; i++) {

						const face = faces[i]!;
						f3(face[0] + offset, face[1] + offset, face[2] + offset);

					}

				} else {

					// Bottom faces

					for (let i = 0; i < flen; i++) {

						const face = faces[i]!;
						f3(face[2], face[1], face[0]);

					}

					// Top faces

					for (let i = 0; i < flen; i++) {

						const face = faces[i]!;
						f3(face[0] + vlen * steps, face[1] + vlen * steps, face[2] + vlen * steps);

					}

				}

				//scope.addGroup( start, verticesArray.length / 3 - start, 0 );

			}

			// Create faces for the z-sides of the shape

			function buildSideFaces(): void {

				//const start = verticesArray.length / 3;
				let layeroffset = 0;
				sidewalls(contour, layeroffset);
				layeroffset += contour.length;

				for (let h = 0, hl = holes.length; h < hl; h++) {

					const ahole = holes[h]!;
					sidewalls(ahole, layeroffset);

					//, true
					layeroffset += ahole.length;

				}


				//scope.addGroup( start, verticesArray.length / 3 - start, 1 );


			}

			function sidewalls(contour: vec3[], layeroffset: number): void {

				let i = contour.length;

				while (--i >= 0) {

					const j = i;
					let k = i - 1;
					if (k < 0) k = contour.length - 1;

					//console.log('b', i,j, i-1, k,vertices.length);

					for (let s = 0, sl = (steps + bevelSegments * 2); s < sl; s++) {

						const slen1 = vlen * s;
						const slen2 = vlen * (s + 1);

						const a = layeroffset + j + slen1,
							b = layeroffset + k + slen1,
							c = layeroffset + k + slen2,
							d = layeroffset + j + slen2;

						f4(a, b, c, d);

					}

				}

			}

			function v(x: number, y: number, z: number): void {

				placeholder.push(x);
				placeholder.push(y);
				placeholder.push(z);

			}


			function f3(a: number, b: number, c: number): void {
				addIndex(a + startIndex);
				addIndex(b + startIndex);
				addIndex(c + startIndex);

				addVertex(a);
				addVertex(b);
				addVertex(c);

				const nextIndex = verticesArray.length / 3;
				const uvs = uvgen.generateTopUV(scope, verticesArray, nextIndex - 3, nextIndex - 2, nextIndex - 1);

				addUV(uvs[0]);
				addUV(uvs[1]);
				addUV(uvs[2]);

			}

			function f4(a: number, b: number, c: number, d: number): void {
				addIndex(a + startIndex);
				addIndex(b + startIndex);
				addIndex(d + startIndex);

				addIndex(b + startIndex);
				addIndex(c + startIndex);
				addIndex(d + startIndex);

				addVertex(a);
				addVertex(b);
				addVertex(d);

				addVertex(b);
				addVertex(c);
				addVertex(d);


				const nextIndex = verticesArray.length / 3;
				const uvs = uvgen.generateSideWallUV(scope, verticesArray, nextIndex - 6, nextIndex - 3, nextIndex - 2, nextIndex - 1);

				addUV(uvs[0]);
				addUV(uvs[1]);
				addUV(uvs[3]);

				addUV(uvs[1]);
				addUV(uvs[2]);
				addUV(uvs[3]);

			}

			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			function addIndex(index: number): void {
				indicesArray.push(indicesArray.length);
			}

			function addVertex(index: number): void {
				verticesArray.push(placeholder[index * 3 + 0]!);
				verticesArray.push(placeholder[index * 3 + 1]!);
				verticesArray.push(placeholder[index * 3 + 2]!);
				normalArray.push(1, 0, 0);// TODO: add a proper normal
			}


			function addUV(vector2: vec2): void {
				uvArray.push(vector2[0]);
				uvArray.push(vector2[1]);
			}

		}

	}
	/*
		toJSON() {

			const data = BufferGeometry.prototype.toJSON.call(this);

			const shapes = this.parameters.shapes;
			const options = this.parameters.options;

			return toJSON(shapes, options, data);

		}
	*/
}

export interface UVGenerator {
	generateTopUV(geometry: BufferGeometry, vertices: number[], indexA: number, indexB: number, indexC: number): [vec2, vec2, vec2];
	generateSideWallUV(geometry: BufferGeometry, vertices: number[], indexA: number, indexB: number, indexC: number, indexD: number): [vec2, vec2, vec2, vec2]
}

const WorldUVGenerator = {

	generateTopUV: function (geometry: BufferGeometry, vertices: number[], indexA: number, indexB: number, indexC: number): [vec2, vec2, vec2] {
		const a_x: number = vertices[indexA * 3]!;
		const a_y: number = vertices[indexA * 3 + 1]!;
		const b_x: number = vertices[indexB * 3]!;
		const b_y: number = vertices[indexB * 3 + 1]!;
		const c_x: number = vertices[indexC * 3]!;
		const c_y: number = vertices[indexC * 3 + 1]!;

		return [
			vec2.fromValues(a_x, a_y),
			vec2.fromValues(b_x, b_y),
			vec2.fromValues(c_x, c_y)
		];
	},

	generateSideWallUV: function (geometry: BufferGeometry, vertices: number[], indexA: number, indexB: number, indexC: number, indexD: number): [vec2, vec2, vec2, vec2] {

		const a_x: number = vertices[indexA * 3]!;
		const a_y: number = vertices[indexA * 3 + 1]!;
		const a_z: number = vertices[indexA * 3 + 2]!;
		const b_x: number = vertices[indexB * 3]!;
		const b_y: number = vertices[indexB * 3 + 1]!;
		const b_z: number = vertices[indexB * 3 + 2]!;
		const c_x: number = vertices[indexC * 3]!;
		const c_y: number = vertices[indexC * 3 + 1]!;
		const c_z: number = vertices[indexC * 3 + 2]!;
		const d_x: number = vertices[indexD * 3]!;
		const d_y: number = vertices[indexD * 3 + 1]!;
		const d_z: number = vertices[indexD * 3 + 2]!;

		if (Math.abs(a_y - b_y) < Math.abs(a_x - b_x)) {

			return [
				vec2.fromValues(a_x, 1 - a_z),
				vec2.fromValues(b_x, 1 - b_z),
				vec2.fromValues(c_x, 1 - c_z),
				vec2.fromValues(d_x, 1 - d_z)
			];

		} else {

			return [
				vec2.fromValues(a_y, 1 - a_z),
				vec2.fromValues(b_y, 1 - b_z),
				vec2.fromValues(c_y, 1 - c_z),
				vec2.fromValues(d_y, 1 - d_z)
			];

		}

	}

};

/*
function toJSON(shapes, options, data) {

	data.shapes = [];

	if (Array.isArray(shapes)) {

		for (let i = 0, l = shapes.length; i < l; i++) {

			const shape = shapes[i];

			data.shapes.push(shape.uuid);

		}

	} else {

		data.shapes.push(shapes.uuid);

	}

	if (options.extrudePath !== undefined) data.options.extrudePath = options.extrudePath.toJSON();

	return data;

}
*/


export { ExtrudeGeometry as ExtrudeBufferGeometry, ExtrudeGeometry };
