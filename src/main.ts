import './styles.css';
import petIdleUrl from './assets/pet-idle.webp';
import petRestPhoneUrl from './assets/pet-rest-phone.webp';
import petRestTiptoeUrl from './assets/pet-rest-tiptoe.webp';
import petWorkingUrl from './assets/pet-working.webp';
import { createDefaultPetAppearanceConfig } from './pet-appearance';
import { mountPetApp } from './pet-app';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App root #app was not found');
}

void (async () => {
  const appearance = createDefaultPetAppearanceConfig({
    idle: petIdleUrl,
    working: petWorkingUrl,
    'rest-phone': petRestPhoneUrl,
    'rest-tiptoe': petRestTiptoeUrl,
  });

  await mountPetApp(app, {
    appearance,
  });
})();
