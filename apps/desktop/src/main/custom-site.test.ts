import { describe, expect, it } from "vitest";
import {
  addCustomSite,
  addServiceToWorkspace,
  bootstrapAppState,
  duplicateServiceInWorkspace,
} from "./service-catalog.js";
import { partitionFor, serviceForOrigin } from "./session-routing.js";

describe("sites pessoais", () => {
  it.each(["localhost:3000/crm", "crm.interno:8443/vendas", "[::1]:3000/crm"])(
    "aceita endereço com porta %s",
    (address) => {
      const { state, id } = addCustomSite(bootstrapAppState(), "Vendas", address);
      expect(state.services.find((s) => s.id === id)?.startUrl).toBe("https://" + address);
    },
  );
  it.each([
    "file:///C:/teste",
    "https://nome:senha@crm.local",
    "https://",
    "http://site:99999",
    "crm interno",
  ])("explica o endereço inválido", (address) => {
    expect(() => addCustomSite(bootstrapAppState(), "Vendas", address)).toThrow(/endereço/i);
  });
  it("reutiliza o cadastro ao adicionar novamente o mesmo endereço", () => {
    const site = addCustomSite(bootstrapAppState(), "CRM", "crm.example");
    const same = addCustomSite(site.state, "CRM", "https://CRM.example/");
    expect(same.id).toBe(site.id);
    expect(same.state).toBe(site.state);
  });
  it.each([false, true])(
    "duplica o site com a configuração e a conta escolhida (%s)",
    (newGoogleAccount) => {
      const site = addCustomSite(bootstrapAppState(), "CRM", "crm.example");
      const original = site.state.services.find((s) => s.id === site.id)!;
      const copy = duplicateServiceInWorkspace(site.state, site.id, { newGoogleAccount });
      const cloned = copy.state.services.find((s) => s.id === copy.duplicatedId)!;
      expect(cloned).toMatchObject({ customSite: true, startUrl: original.startUrl, pinned: true });
      expect(cloned.profileId === original.profileId).toBe(!newGoogleAccount);
    },
  );
  it("encaminha a origem do CRM ao site, outra origem à aba comum e nunca a outra partição", () => {
    const site = addCustomSite(bootstrapAppState(), "CRM", "crm.example");
    const crm = site.state.services.find((s) => s.id === site.id)!;
    const partition = partitionFor(site.state, crm);
    const home = (s: typeof crm) => s.startUrl;
    expect(serviceForOrigin(site.state, partition, "https://outro.example", home)).toBeUndefined();
    const state = addServiceToWorkspace(site.state, "browser", "Navegador");
    expect(serviceForOrigin(state, partition, "https://crm.example/painel", home)?.id).toBe(
      site.id,
    );
    expect(serviceForOrigin(state, partition, "https://outro.example", home)?.name).toBe(
      "Navegador",
    );
    expect(serviceForOrigin(state, "persist:outra", "https://crm.example", home)).toBeUndefined();
  });
});
