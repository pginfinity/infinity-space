import type { ActivityFactory } from "../types.ts";
import { GongActivity } from "./gong.ts";
import { DeployActivity } from "./deploy.ts";
import { BoardActivity } from "./board.ts";
import { PlaneActivity } from "./plane.ts";
import { GreetActivity } from "./greet.ts";
import { PhotoActivity } from "./photo.ts";
import { PhotoWallActivity } from "./photowall.ts";
import { PainelActivity, supremacyFromEnv } from "./painel.ts";
import { MegafoneActivity, megafoneAdmin } from "./megafone.ts";
import { QuadroActivity } from "./quadro.ts";
import { AgenteDeployActivity } from "./agente.ts";
import { mesasAdmin } from "../mesas/admin.ts";

/** Pacote "escritorio": interações sociais do escritório. */
const create: ActivityFactory = (host) => {
  // A cabine dá a quem saiu na foto o bilhete para o mural de fotos da copa.
  const wall = new PhotoWallActivity(host);
  const emailOf = (id: string) => host.playerEmail?.(id);
  const admin = mesasAdmin(host.store, process.env, emailOf);
  const supremacy = supremacyFromEnv(process.env);
  return [
    new GongActivity(host),
    new DeployActivity(host),
    new BoardActivity(host),
    new PlaneActivity(host),
    new GreetActivity(host),
    new PhotoActivity(host, Date.now, wall),
    wall,
    new PainelActivity(host, { ...admin, supremacy }),
    new MegafoneActivity(host, megafoneAdmin(host.store, process.env, emailOf)),
    new QuadroActivity(host),
    new AgenteDeployActivity(host, { supremacy }),
  ];
};
export default create;
