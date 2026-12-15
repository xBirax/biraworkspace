import {describe, expect, it} from "vitest";
import {notificationChat} from "./session-routing.js";

describe("WhatsApp notification routing", () => {
  it("only accepts the originating account, even when two chats have the same title", () => {
    const payload = JSON.stringify({serviceId:"account-b", title:"Fornecedor"});
    expect(notificationChat(payload,"account-a")).toBeUndefined();
    expect(notificationChat(payload,"account-b")).toBe("Fornecedor");
    expect(notificationChat("null","account-b")).toBeUndefined();
    expect(notificationChat("{","account-b")).toBeUndefined();
  });
});

