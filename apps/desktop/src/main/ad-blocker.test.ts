import { describe, expect, it } from "vitest";
import type { OnBeforeRequestListenerDetails, Session } from "electron";
import {
  AdBlockManager,
  hostnameFromUrl,
  hostnameMatchesFilter,
  isFirstPartyRequest,
  parseNetworkFilterDomains,
} from "./ad-blocker.js";

describe("Bira Browser ad blocker", () => {
  it("extracts supported EasyList network domains and ignores exceptions", () => {
    const filters = parseNetworkFilterDomains(`
      ! comment
      ||doubleclick.net^
      ||ads.example.com^$third-party
      @@||allowed.example.com^
      example.com##.banner
    `);

    expect(filters).toEqual(new Set(["doubleclick.net", "ads.example.com"]));
  });

  it("matches a domain and its subdomains without matching lookalikes", () => {
    const filters = new Set(["doubleclick.net"]);
    expect(hostnameMatchesFilter("ad.doubleclick.net", filters)).toBe(true);
    expect(hostnameMatchesFilter("doubleclick.net", filters)).toBe(true);
    expect(hostnameMatchesFilter("notdoubleclick.net", filters)).toBe(false);
  });

  it("ignores site-scoped rules instead of blocking them everywhere", () => {
    const filters = parseNetworkFilterDomains(`
      ||cdn.example.com^$domain=outrosite.com
      ||tracker.example.com^$third-party
    `);

    expect(filters).toEqual(new Set(["tracker.example.com"]));
  });

  it("treats the page's own domain and its subdomains as first-party", () => {
    expect(isFirstPartyRequest("web.whatsapp.com", "web.whatsapp.com")).toBe(true);
    expect(isFirstPartyRequest("whatsapp.com", "static.whatsapp.com")).toBe(true);
    expect(isFirstPartyRequest("web.whatsapp.com", "whatsapp.com")).toBe(true);
    expect(isFirstPartyRequest("web.whatsapp.com", "mmg.whatsapp.net")).toBe(false);
    expect(isFirstPartyRequest("", "doubleclick.net")).toBe(false);
  });

  it("extracts only valid URL hostnames", () => {
    expect(hostnameFromUrl("https://www.example.com/path")).toBe("www.example.com");
    expect(hostnameFromUrl("not a url")).toBe("");
  });
});

type Listener = (
  details: OnBeforeRequestListenerDetails,
  callback: (response: { cancel?: boolean }) => void,
) => void;

/** Sessão falsa: só o onBeforeRequest que o attach usa. */
function fakeSession(): { session: Session; listeners: Listener[] } {
  const listeners: Listener[] = [];
  const session = {
    webRequest: { onBeforeRequest: (listener: Listener) => listeners.push(listener) },
  };
  return { session: session as unknown as Session, listeners };
}

function blocker(pageUrl: string | undefined, adrBlocked?: string[]): AdBlockManager {
  return new AdBlockManager(
    "unused.json",
    () => true,
    () => [],
    () => pageUrl,
    undefined,
    (id, url) => adrBlocked?.push(`${id} ${url}`),
  );
}

/** Roda uma requisição pelo handler e devolve a resposta dada a ele. */
function request(
  listeners: Listener[],
  url: string,
  page: Partial<OnBeforeRequestListenerDetails> = {},
): { cancel?: boolean } | undefined {
  let response: { cancel?: boolean } | undefined;
  const details = {
    url,
    resourceType: "xhr",
    webContentsId: 1,
    referrer: "https://web.whatsapp.com/",
    ...page,
  } as OnBeforeRequestListenerDetails;
  for (const listener of listeners) listener(details, (given) => (response = given));
  return response;
}

describe("Bira Browser ad blocker por sessão", () => {
  it("não cancela anúncio na sessão sem abas do navegador", () => {
    const { session, listeners } = fakeSession();

    blocker("https://web.whatsapp.com/").attach(session, { ads: false });

    // doubleclick.net está na lista embutida: antes, saía cancelado em toda sessão.
    expect(request(listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({});
  });

  it("mantém a política ADR na sessão sem abas do navegador", () => {
    const adrBlocked: string[] = [];
    const { session, listeners } = fakeSession();

    blocker("https://web.whatsapp.com/", adrBlocked).attach(session, { ads: false });

    // Recurso ADR pedido de fora do app: continua cancelado.
    expect(request(listeners, "https://app.adragencia.com.br/api/dados")).toEqual({ cancel: true });

    // Navegação para o app ADR sem página conhecida: cancelada e avisada.
    const unknownPage = fakeSession();
    blocker(undefined, adrBlocked).attach(unknownPage.session, { ads: false });
    expect(
      request(unknownPage.listeners, "https://app.adragencia.com.br/", { resourceType: "mainFrame" }),
    ).toEqual({ cancel: true });
    expect(adrBlocked).toEqual(["1 https://app.adragencia.com.br/"]);
  });

  it("mantém a política ADR liberando o que já liberava", () => {
    const insideApp = {
      webContentsId: 2,
      referrer: "https://app.adragencia.com.br/painel",
    };

    // Página do próprio app: o recurso ADR é permitido, com ou sem anúncios.
    const { session, listeners } = fakeSession();
    blocker("https://app.adragencia.com.br/painel").attach(session, { ads: false });
    expect(request(listeners, "https://app.adragencia.com.br/api/dados", insideApp)).toEqual({});

    // O socket do app é reconhecido como endpoint ADR.
    const socket = fakeSession();
    blocker("https://app.adragencia.com.br/painel").attach(socket.session, { ads: false });
    expect(
      request(socket.listeners, "wss://app.adragencia.com.br/socket", {
        ...insideApp,
        resourceType: "webSocket",
      }),
    ).toEqual({});
  });

  it("segue bloqueando anúncios quando ads é true ou omitido", () => {
    const explicit = fakeSession();
    blocker("https://web.whatsapp.com/").attach(explicit.session, { ads: true });
    expect(request(explicit.listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({
      cancel: true,
    });

    const omitted = fakeSession();
    blocker("https://web.whatsapp.com/").attach(omitted.session);
    expect(request(omitted.listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({
      cancel: true,
    });
  });

  it("liga o bloqueio quando uma aba do navegador chega a uma sessão já anexada", () => {
    const shared = fakeSession();
    const manager = blocker("https://web.whatsapp.com/");
    manager.attach(shared.session, { ads: false });
    expect(request(shared.listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({});
    manager.attach(shared.session, { ads: true });
    // Mesmo listener: o segundo attach não registra outro.
    expect(shared.listeners).toHaveLength(1);
    expect(request(shared.listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({
      cancel: true,
    });
    // Uma view sem abas criada depois não desliga o que já estava ligado.
    manager.attach(shared.session, { ads: false });
    expect(request(shared.listeners, "https://ad.doubleclick.net/tracker.js")).toEqual({
      cancel: true,
    });
  });
});
