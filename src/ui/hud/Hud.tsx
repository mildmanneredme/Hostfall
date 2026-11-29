import './hud.css';
import './production.css';
import { AbilityBar } from './AbilityBar';
import { Minimap } from './Minimap';
import { ProductionPanel } from './ProductionPanel';
import { ResourceBar } from './ResourceBar';
import { SquadPanel } from './SquadPanel';
import { replayState } from '../state';

/** The HUD panels on the theme tokens. Mount once inside the overlay root. */
export function Hud() {
  // A replay takes no orders, so the controls that give them stay away.
  const watching = replayState.value !== 'off';
  return (
    <>
      <Minimap />
      <SquadPanel />
      {!watching && <AbilityBar />}
      {!watching && <ProductionPanel />}
      <ResourceBar />
    </>
  );
}
