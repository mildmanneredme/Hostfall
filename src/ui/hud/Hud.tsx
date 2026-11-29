import './hud.css';
import './production.css';
import { Minimap } from './Minimap';
import { ProductionPanel } from './ProductionPanel';
import { ResourceBar } from './ResourceBar';
import { SquadPanel } from './SquadPanel';

/** The HUD panels on the theme tokens. Mount once inside the overlay root. */
export function Hud() {
  return (
    <>
      <Minimap />
      <SquadPanel />
      <ProductionPanel />
      <ResourceBar />
    </>
  );
}
