"""Offline area import. Within each source list the first valid sample wins."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import transform
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates


def mosaic(tiles, root, area, X, Y, *, relative=False):
    lat, lon = area['origin']['lat'], area['origin']['lon']
    degrees = np.pi * 6371000 / 180
    values = np.full(X.shape, np.nan)
    used = {}
    for tile in tiles:
        path = root / tile['file']
        with rasterio.open(path) as src:
            xs, ys = transform('EPSG:4326', src.crs, (lon+X.ravel()/(degrees*np.cos(np.radians(lat)))).tolist(),
                               (lat+Y.ravel()/degrees).tolist())
            col, row = (~src.transform) * (np.array(xs), np.array(ys))
            data = src.read(1, masked=True).astype('float32').filled(np.nan)
            z = map_coordinates(data, (row-.5, col-.5), order=1, cval=np.nan).reshape(X.shape)
            mask = ~np.isfinite(values) & np.isfinite(z)
            used[tile['title']] = int(mask.sum())
            values[mask] = z[mask] if relative else z[mask] + tile['offset']
    if relative:
        # A hole in the detail layer must reveal the base, never a copied neighbour.
        return values, used
    gap = ~np.isfinite(values)
    if gap.any():
        distances, idx = distance_transform_edt(gap, return_indices=True)
        if gap.all() or distances.max() > 2:
            raise ValueError('Missing coverage')
        values[gap] = values[tuple(idx)][gap]
    return values, dict(samples=used, nearest=int(gap.sum()))


def smoothstep(fraction):
    t = np.clip(fraction, 0, 1)
    return t*t*(3-2*t)


def add_relief(base, detail, step, settings, shore):
    """Keep local terrain variation, with broad elevations anchored to the base.

    The smoothed difference includes vegetation and surface-model biases. This
    is a local game adjustment, not a transformation between vertical datums.
    """
    sigma = settings['sigma'] / step
    fade = settings['fade'] / step
    if not (0 < sigma < np.inf and 0 < fade < np.inf):
        raise ValueError('Relief smoothing and fade distances must be positive')
    valid = np.isfinite(detail)
    delta = np.where(valid, detail-base, 0)
    # Normalize by valid support so a void or tile edge contributes no zero heights.
    support = gaussian_filter(valid.astype(float), sigma, mode='constant')
    mean = gaussian_filter(delta, sigma, mode='constant')
    np.divide(mean, support, out=mean, where=support > 0)
    adjusted = base + delta - mean
    # The outermost row/column must remain on the parent surface. Treat each
    # internal void the same way, with the first valid ring at zero weight.
    distance = distance_transform_edt(np.pad(valid, 1))[1:-1, 1:-1]
    weight = smoothstep((distance-1) / fade)
    if shore:
        # A different lake level in the DTM must not turn water into dry land.
        if not 0 < settings['shoreFade'] < np.inf:
            raise ValueError('Relief shore fade must be positive')
        weight *= smoothstep((np.minimum(base, adjusted)-shore['level']) / settings['shoreFade'])
    counts = dict(baseOnly=int((weight == 0).sum()), full=int((weight == 1).sum()),
                  transition=int(((weight > 0) & (weight < 1)).sum()))
    return base + weight*(adjusted-base), counts


def triggers(h, X, Y, step, first):
    """Space game triggers on sunlit shoulders, with one near take-off."""
    north, east = np.gradient(h, step)
    slope = np.hypot(north, east)
    # Unit normal dotted with a fixed SSE sun, plus local convexity.
    light = (0.74 - 0.26*east + 0.62*north) / np.hypot(1, slope)
    prominence = h - gaussian_filter(h, 210/step)
    score = light + np.clip(prominence / 280, 0, .35)
    good = ((slope > .21) & (slope < 1.25) & (prominence > 6) &
            (light > .78) & (h < 3010) & (X > -14500) & (X < 13200) &
            (Y > -9000) & (Y < 7000))
    # Keep one local maximum per neighbourhood, then enforce spacing across
    # neighbours. Distinct from real flight observations or forecasts.
    from scipy.ndimage import maximum_filter
    peaks = good & (score == maximum_filter(np.where(good, score, 0), size=21))
    indices = np.flatnonzero(peaks)
    points = [first]
    for k in indices[np.argsort(-score.flat[indices], kind='stable')]:
        x, y = int(X.flat[k]), int(Y.flat[k])
        spacing = 850 if abs(x) < 3700 and abs(y) < 3500 else 1370
        if all((x-u)**2 + (y-v)**2 >= spacing**2 for u, v in points):
            points.append([x, y])
    return points


def build(cfg, root, out):
    area = dict(cfg['area'], grids=[])
    relief = cfg.get('relief')
    tiles = cfg['tiles'] + (relief['tiles'] if relief else [])
    for tile in tiles:
        if not all(tile.get(k, '').strip() for k in ('title', 'license', 'resolution', 'datum')):
            raise ValueError('Require title, rights, resolution and source datum')
        if tile in cfg['tiles'] and not np.isfinite(tile.get('offset', np.nan)):
            raise ValueError('Require an approved base offset to '+area['datum'])
        if tile.get('sha256'):
            with (root/tile['file']).open('rb') as source:
                digest = hashlib.file_digest(source, 'sha256').hexdigest()
            if digest.upper() != tile['sha256'].upper():
                raise ValueError('Unexpected source version: '+tile['file'])
    if len({tile['title'] for tile in tiles}) != len(tiles):
        raise ValueError('Tile titles must be unique in the sample log')
    stats = []
    rasters = {}
    sources = set()
    parent = None
    for x, y, xmax, ymax, step in reversed(cfg['grids']):
        X, Y = np.meshgrid(np.arange(x, xmax+1, step), np.arange(y, ymax+1, step))
        h, counts = mosaic(cfg['tiles'], root, area, X, Y)
        sources.update(name for name, count in counts['samples'].items() if count)
        if relief and step == cfg['grids'][0][-1]:
            detail, used = mosaic(relief['tiles'], root, area, X, Y, relative=True)
            h, weights = add_relief(h, detail, step, relief, cfg.get('shore'))
            counts['relief'] = dict(samples=used, **weights)
            if weights['baseOnly'] < h.size:
                sources.update(name for name, count in used.items() if count)
        stats.append(dict(step=step, **counts))
        if 'shore' in cfg:
            s = cfg['shore']
            a = np.radians(s['heading'])
            along, cross = X*np.sin(a)+Y*np.cos(a), X*np.cos(a)-Y*np.sin(a)
            alpha = np.clip((170-abs(along))/60,0,1)*np.clip((65-abs(cross))/35,0,1)
            surface = s['level']+(s['grass']-s['level'])*np.clip((cross+23)/5,0,1)
            h = h*(1-alpha)+surface*alpha
        # A small level target keeps the paint, contact and scoring on the
        # same plane. Taper into the surveyed ground outside the field.
        if 'meadow' in cfg:
            field = cfg['meadow']
            a = np.radians(field.get('heading', 0))
            along, cross = X*np.sin(a)+Y*np.cos(a), X*np.cos(a)-Y*np.sin(a)
            dx = np.maximum(0, abs(cross) - field['halfWidth'])
            dy = np.maximum(0, abs(along) - field['halfDepth'])
            weight = smoothstep(np.hypot(dx, dy) / field['fade'])
            h = field['level'] + (h-field['level'])*weight
        if parent:
            px, py, ps, heights = parent
            blend = np.minimum.reduce([X-x, xmax-X, Y-y, ymax-Y]) / ps
            coarse = map_coordinates(heights.astype(float), ((Y-py)/ps, (X-px)/ps), order=1)/10
            h = coarse+(h-coarse)*np.clip(blend,0,1)
        # Preserve decimetre spacing above 3276 m. All interpolation (including
        # the parent border) stays in absolute metres above sea level.
        stored = h - area.get('heightOffset', 0)
        if not np.isfinite(stored).all() or stored.min() < -3276 or stored.max() > 3276:
            raise ValueError('height overflow')
        levels = np.rint(stored*10).astype('<i2')
        if 'convection' in cfg and step == cfg['convection']['step']:
            area['thermals'] = triggers(h, X, Y, step, cfg['convection']['first'])
        parent = x,y,step,levels.astype(float)+area.get('heightOffset', 0)*10
        file = 'terrain-'+str(step)+'.bin'
        rasters[file] = levels
        area['grids'].insert(0,dict(x=x,y=y,step=step,nx=X.shape[1],ny=Y.shape[0],file=file))
    area['sources'] = [{k:t[k] for k in ('title','license','resolution')}
                       for t in tiles if t['title'] in sources]
    out.mkdir(exist_ok=True, parents=True)
    for file, levels in rasters.items():
        levels.tofile(out/file)
    (out/'area.json').write_text(json.dumps(area, indent=2)+'\n', encoding='utf8', newline='\n')
    print(json.dumps(dict(tiles=cfg['tiles'],relief=relief,grids=stats,datum=area['datum']),indent=2))
    return stats


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ['config','raw','output']:
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding='utf8')), args.raw, args.output)
