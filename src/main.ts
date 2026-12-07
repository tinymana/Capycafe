import './styles.css';
import { App } from './app';

const root = document.getElementById('app')!;
const app = new App(root);
void app.start();
