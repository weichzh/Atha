import "./app/framework.ts";
import { mount } from "svelte";
import App from "./app/App.svelte";
import { bindSystemBarsListeners } from "./lib/data/system-bars.ts";
import { installGlobalBackDispatcher } from "./lib/data/back-stack.ts";
import "./styles/app.css";

bindSystemBarsListeners();
installGlobalBackDispatcher();
mount(App, { target: document.getElementById("app")! });
