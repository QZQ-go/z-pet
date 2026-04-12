import './styles.css';
import petIdleUrl from './assets/pet-idle.png';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App root #app was not found');
}

app.innerHTML = renderPetStage({
  state: createPetState(),
  assetUrl: petIdleUrl,
});
