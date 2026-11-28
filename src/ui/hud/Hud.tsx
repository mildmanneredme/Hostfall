import './hud.css';
import { Minimap } from './Minimap';
import { SquadPanel } from './SquadPanel';

/** The HUD panels on the theme tokens. Mount once inside the overlay root. */
export function Hud() {
  return (
    <>
      <Minimap />
      <SquadPanel />
    </>
  );
}
