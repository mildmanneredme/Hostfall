"""Helpers shared by the Kilnborn Partdown generators (gen.py in each art-src/cad/kilnborn-*). mm, Z up, models face -y."""
def part(name, mat, col, lines, dens):
    return '\n'.join(['partdown 2', f'part "{name}" {{', f'  material "{mat}" (density: {dens} g/mm3)', f'  color "{col}"', '  made by cast'] + lines + ['  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])', '}']) + '\n'
def rev(name, pts, comment='', cx=0, z0=0):
    """Solid of revolution about a vertical axis at x = cx; pts are (radius, height) from the axis."""
    p = [[cx + r, z0 + z] for r, z in pts]
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_profile on xz {{ s = polygon({p}) }}', f'  {name} = revolve({name}_profile, axis: y, at: {cx})']
def xzslab(name, pts, yc, t, comment=''):
    """Polygon in (x, z), thickened t along y and centred on y = yc."""
    d = -(yc + t / 2)
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on xz({d}) {{ s = polygon({pts}) }}', f'  {name} = extrude({name}_plan, {t})']
def yzslab(name, pts, xc, t, comment=''):
    """Polygon in (y, z), thickened t along x and centred on x = xc."""
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on yz({xc - t / 2}) {{ s = polygon({pts}) }}', f'  {name} = extrude({name}_plan, {t})']
def xyslab(name, pts, z0, t, comment=''):
    """Polygon in (x, y) from z = z0 up t."""
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on xy({z0}) {{ s = polygon({pts}) }}', f'  {name} = extrude({name}_plan, {t})']
def post(name, x, y, z0, d, h, comment=''):
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on xy({z0}) {{ s = circle(d: {d}, center: [{x}, {y}]) }}', f'  {name} = extrude({name}_plan, {h})']
def block(name, x, y, z0, w, dp, h, corner=0, comment=''):
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on xy({z0}) {{ s = rect({w}, {dp}, center: [{x}, {y}], corner: {corner}) }}', f'  {name} = extrude({name}_plan, {h})']
def yzdisc(name, y, z, d, xc, t, comment=''):
    """Disc (axis along x) of diameter d at (y, z), thickened t along x and centred on x = xc."""
    return ([f'  // {comment}'] if comment else []) + [f'  sketch {name}_plan on yz({xc - t / 2}) {{ s = circle(d: {d}, center: [{y}, {z}]) }}', f'  {name} = extrude({name}_plan, {t})']
