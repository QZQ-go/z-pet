import './styles.css';
import petIdleUrl from './assets/pet-idle.png';
import petWorkingUrl from './assets/pet-working.png';
import { mountPetApp } from './pet-app';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App root #app was not found');
}

void (async () => {
  await mountPetApp(app, {
    idleAssetUrl: petIdleUrl,
    workingAssetUrl: petWorkingUrl,
  });
})();
