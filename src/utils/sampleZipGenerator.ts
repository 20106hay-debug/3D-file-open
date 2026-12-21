import JSZip from 'jszip';

export type SampleTilePreset = 'north-point' | 'chai-wan';

interface BuildingSpec {
  dx: number;
  dy: number;
  width: number;
  depth: number;
  height: number;
  mat: string;
}

interface SampleTileSpec {
  objName: string;
  mtlName: string;
  texName: string;
  texBg: string;
  texWin: string;
  texAccent: string;
  subfolder: string;
  buildings: BuildingSpec[];
}

function createProceduralFacadePng(
  bgHex: string,
  windowHex: string,
  accentHex: string,
  cols: number,
  rows: number,
): Uint8Array {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = accentHex;
    const bandH = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillRect(0, r * bandH, size, 3);
    }

    const padX = size / cols;
    const padY = size / rows;
    ctx.fillStyle = windowHex;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillRect(
          c * padX + padX * 0.18,
          r * padY + padY * 0.22,
          padX * 0.64,
          padY * 0.56,
        );
      }
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function appendBoxObj(
  lines: string[],
  vOffset: number,
  vtOffset: number,
  originX: number,
  originY: number,
  baseZ: number,
  w: number,
  d: number,
  h: number,
  name: string,
  matName: string,
): { nextV: number; nextVt: number } {
  const x0 = originX - w * 0.5;
  const x1 = originX + w * 0.5;
  const y0 = originY - d * 0.5;
  const y1 = originY + d * 0.5;
  const z0 = baseZ;
  const z1 = baseZ + h;

  lines.push(`o ${name}`);
  lines.push(`usemtl ${matName}`);

  const verts = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  for (const [vx, vy, vz] of verts) {
    lines.push(`v ${vx.toFixed(3)} ${vy.toFixed(3)} ${vz.toFixed(3)}`);
  }

  const uvs = [
    [0, 0],
    [1, 0],
    [1, Math.max(1, Math.round(h / 24))],
    [0, Math.max(1, Math.round(h / 24))],
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (const [u, v] of uvs) {
    lines.push(`vt ${u.toFixed(3)} ${v.toFixed(3)}`);
  }

  const v = (i: number) => vOffset + i;
  const vt = (i: number) => vtOffset + i;

  const faces: [number, number, number, number, number, number, number, number][] = [
    [0, 0, 1, 1, 5, 2, 4, 3],
    [1, 0, 2, 1, 6, 2, 5, 3],
    [2, 0, 3, 1, 7, 2, 6, 3],
    [3, 0, 0, 1, 4, 2, 7, 3],
    [4, 4, 5, 5, 6, 6, 7, 7],
    [3, 4, 2, 5, 1, 6, 0, 7],
  ];

  for (const [a, ta, b, tb, c, tc, dIdx, td] of faces) {
    lines.push(`f ${v(a)}/${vt(ta)} ${v(b)}/${vt(tb)} ${v(c)}/${vt(tc)}`);
    lines.push(`f ${v(a)}/${vt(ta)} ${v(c)}/${vt(tc)} ${v(dIdx)}/${vt(td)}`);
  }

  return { nextV: vOffset + 8, nextVt: vtOffset + 8 };
}

export async function generateSampleCsdiZip(
  preset: SampleTilePreset,
): Promise<{ file: File; label: string }> {
  const zip = new JSZip();
  const isNorthPoint = preset === 'north-point';

  const baseEasting = isNorthPoint ? 838420.5 : 842180.25;
  const baseNorthing = isNorthPoint ? 816910.75 : 814120.5;
  const label = isNorthPoint
    ? 'HK_CSDI_11-SE-2C_NorthPoint.zip'
    : 'HK_CSDI_11-SE-24A_ChaiWan.zip';

  // Intentionally insert entries OUT OF ORDER so automatic ID/coordinate sorting is visibly demonstrated
  const tileSpecs: SampleTileSpec[] = isNorthPoint
    ? [
        {
          objName: 'Tile_+254_+110.obj',
          mtlName: 'Tile_+254_+110.mtl',
          texName: 'Tile_+254_+110_facade.png',
          texBg: '#64748b',
          texWin: '#bae6fd',
          texAccent: '#334155',
          subfolder: 'Tile_+254_+110',
          buildings: [
            { dx: 76, dy: -16, width: 64, depth: 62, height: 2, mat: 'Mat_Tile' },
            { dx: 76, dy: -18, width: 32, depth: 30, height: 96, mat: 'Mat_Tile' },
            { dx: 76, dy: -18, width: 44, depth: 40, height: 18, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: 'Tile_+250_+111.obj',
          mtlName: 'Tile_+250_+111.mtl',
          texName: 'Tile_+250_+111_facade.png',
          texBg: '#475569',
          texWin: '#e0f2fe',
          texAccent: '#1e293b',
          subfolder: 'Tile_+250_+111',
          buildings: [
            { dx: 0, dy: 44, width: 68, depth: 56, height: 2, mat: 'Mat_Tile' },
            { dx: -10, dy: 44, width: 36, depth: 28, height: 64, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: 'Tile_+250_+108.obj',
          mtlName: 'Tile_+250_+108.mtl',
          texName: 'Tile_+250_+108_facade.png',
          texBg: '#71717a',
          texWin: '#fde68a',
          texAccent: '#27272a',
          subfolder: 'Tile_+250_+108',
          buildings: [
            { dx: 0, dy: -22, width: 68, depth: 60, height: 2, mat: 'Mat_Tile' },
            { dx: -4, dy: -22, width: 34, depth: 28, height: 78, mat: 'Mat_Tile' },
            { dx: -4, dy: -22, width: 46, depth: 36, height: 16, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: '11-SE-10B_Tower.obj',
          mtlName: '11-SE-10B_Tower.mtl',
          texName: '11-SE-10B_glass.png',
          texBg: '#52525b',
          texWin: '#a5f3fc',
          texAccent: '#18181b',
          subfolder: 'Sheets/11-SE-10B',
          buildings: [
            { dx: -74, dy: 42, width: 58, depth: 54, height: 2, mat: 'Mat_Tile' },
            { dx: -74, dy: 42, width: 28, depth: 26, height: 86, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: '11-SE-2C_Podium.obj',
          mtlName: '11-SE-2C_Podium.mtl',
          texName: '11-SE-2C_stone.png',
          texBg: '#94a3b8',
          texWin: '#f1f5f9',
          texAccent: '#475569',
          subfolder: 'Sheets/11-SE-2C',
          buildings: [
            { dx: -74, dy: -22, width: 62, depth: 56, height: 2, mat: 'Mat_Tile' },
            { dx: -74, dy: -22, width: 42, depth: 34, height: 34, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: '11-SE-6A-1_Deck.obj',
          mtlName: '11-SE-6A-1_Deck.mtl',
          texName: '11-SE-6A-1_concrete.png',
          texBg: '#6b7280',
          texWin: '#cbd5e1',
          texAccent: '#374151',
          subfolder: 'Sheets/11-SE-6A-1',
          buildings: [
            { dx: 76, dy: 44, width: 62, depth: 54, height: 2, mat: 'Mat_Tile' },
            { dx: 76, dy: 44, width: 30, depth: 26, height: 48, mat: 'Mat_Tile' },
          ],
        },
      ]
    : [
        {
          objName: 'Tile_+202_+040.obj',
          mtlName: 'Tile_+202_+040.mtl',
          texName: 'Tile_+202_+040_wall.png',
          texBg: '#78716c',
          texWin: '#fde68a',
          texAccent: '#44403c',
          subfolder: 'Tile_+202_+040',
          buildings: [
            { dx: 64, dy: 0, width: 64, depth: 70, height: 2, mat: 'Mat_Tile' },
            { dx: 64, dy: 4, width: 32, depth: 36, height: 84, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: 'Tile_+200_+042.obj',
          mtlName: 'Tile_+200_+042.mtl',
          texName: 'Tile_+200_+042_wall.png',
          texBg: '#57534e',
          texWin: '#fed7aa',
          texAccent: '#292524',
          subfolder: 'Tile_+200_+042',
          buildings: [
            { dx: -16, dy: 58, width: 70, depth: 56, height: 2, mat: 'Mat_Tile' },
            { dx: -16, dy: 58, width: 38, depth: 28, height: 46, mat: 'Mat_Tile' },
          ],
        },
        {
          objName: 'Tile_+200_+040.obj',
          mtlName: 'Tile_+200_+040.mtl',
          texName: 'Tile_+200_+040_wall.png',
          texBg: '#64748b',
          texWin: '#bae6fd',
          texAccent: '#334155',
          subfolder: 'Tile_+200_+040',
          buildings: [
            { dx: -16, dy: -8, width: 72, depth: 64, height: 2, mat: 'Mat_Tile' },
            { dx: -24, dy: -8, width: 28, depth: 28, height: 68, mat: 'Mat_Tile' },
            { dx: 6, dy: -4, width: 22, depth: 24, height: 38, mat: 'Mat_Tile' },
          ],
        },
      ];

  for (const spec of tileSpecs) {
    const folder = zip.folder(spec.subfolder)!;
    const png = createProceduralFacadePng(spec.texBg, spec.texWin, spec.texAccent, 6, 8);
    folder.file(spec.texName, png);

    const mtlText = [
      `# Companion material for ${spec.objName}`,
      'newmtl Mat_Tile',
      'Ka 0.25 0.25 0.25',
      'Kd 1.0 1.0 1.0',
      'Ks 0.1 0.1 0.1',
      'd 1.0',
      `map_Kd ${spec.texName}`,
    ].join('\n');
    folder.file(spec.mtlName, mtlText);

    const objLines: string[] = [`# HK CSDI Tile ${spec.objName}`, `mtllib ${spec.mtlName}`];
    let nextV = 1;
    let nextVt = 1;
    spec.buildings.forEach((b, idx) => {
      const res = appendBoxObj(
        objLines,
        nextV,
        nextVt,
        baseEasting + b.dx,
        baseNorthing + b.dy,
        b.height <= 2 ? 4.0 : 6.0,
        b.width,
        b.depth,
        b.height,
        `${spec.objName}_${idx + 1}`,
        b.mat,
      );
      nextV = res.nextV;
      nextVt = res.nextVt;
    });
    folder.file(spec.objName, objLines.join('\n'));
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const file = new File([blob], label, { type: 'application/zip' });
  return { file, label };
}
