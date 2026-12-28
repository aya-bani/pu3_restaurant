import { describe, expect, it } from "vitest";

import {
  addressFieldsSchema,
  defaultDeliveryChoice,
  formatSgPhone,
  labelChoiceFor,
  labelFromChoice,
  linkAccountSchema,
  sortAddresses,
  type SavedAddress,
} from "@/lib/account";

const base: SavedAddress = {
  id: "a",
  label: "Home",
  recipientName: null,
  recipientPhone: null,
  address: "Blk 1",
  postalCode: "521123",
  unitNumber: null,
  instructions: null,
  isDefault: false,
  createdAt: "2026-12-01T00:00:00Z",
};

describe("mobile number for account linking", () => {
  it.each(["91234567", "9123 4567", "+65 9123 4567", "(65) 9123.4567", "65-91234567"])(
    "accepts %s as 91234567",
    (mobile) => {
      expect(linkAccountSchema.parse({ mobile }).mobile).toBe("91234567");
    },
  );

  it.each(["", "1234567", "12345678", "9123 456", "abc"])("rejects %j", (mobile) => {
    expect(linkAccountSchema.safeParse({ mobile }).success).toBe(false);
  });
});

describe("address fields", () => {
  const valid = {
    label: "Home",
    recipientName: "",
    recipientPhone: "",
    address: "Blk 123 Tampines St 11",
    postalCode: "521123",
    unitNumber: "",
    instructions: "",
  };

  it("turns empty optional fields into nothing saved", () => {
    expect(addressFieldsSchema.parse(valid)).toMatchObject({
      recipientName: null,
      recipientPhone: null,
      unitNumber: null,
      instructions: null,
    });
  });

  it("normalises the recipient mobile and rejects a bad one", () => {
    expect(
      addressFieldsSchema.parse({ ...valid, recipientPhone: "+65 8123 4567" }).recipientPhone,
    ).toBe("81234567");
    expect(addressFieldsSchema.safeParse({ ...valid, recipientPhone: "1234" }).success).toBe(false);
  });

  it("requires an address and a 6-digit postal code", () => {
    expect(addressFieldsSchema.safeParse({ ...valid, address: " " }).success).toBe(false);
    expect(addressFieldsSchema.safeParse({ ...valid, postalCode: "12345" }).success).toBe(false);
  });

  it("matches the database limits", () => {
    expect(addressFieldsSchema.safeParse({ ...valid, label: "x".repeat(41) }).success).toBe(false);
    expect(addressFieldsSchema.safeParse({ ...valid, unitNumber: "x".repeat(21) }).success).toBe(
      false,
    );
    expect(addressFieldsSchema.safeParse({ ...valid, instructions: "x".repeat(501) }).success).toBe(
      false,
    );
  });
});

describe("address labels", () => {
  it("maps saved labels to the form's chips and back", () => {
    expect(labelChoiceFor("Home")).toEqual({ choice: "Home", custom: "" });
    expect(labelChoiceFor("Other")).toEqual({ choice: "Other", custom: "" });
    expect(labelChoiceFor("Mum's place")).toEqual({ choice: "Other", custom: "Mum's place" });
    expect(labelFromChoice("Office", "ignored")).toBe("Office");
    expect(labelFromChoice("Other", "  ")).toBe("Other");
    expect(labelFromChoice("Other", " Gym ")).toBe("Gym");
  });
});

describe("address list order and delivery choice", () => {
  const home = { ...base, id: "home", createdAt: "2026-12-01T00:00:00Z" };
  const office = {
    ...base,
    id: "office",
    label: "Office",
    isDefault: true,
    createdAt: "2026-12-02T00:00:00Z",
  };
  const gym = { ...base, id: "gym", label: "Gym", createdAt: "2026-12-03T00:00:00Z" };

  it("puts the default first, then oldest first", () => {
    expect(sortAddresses([gym, home, office]).map((a) => a.id)).toEqual(["office", "home", "gym"]);
  });

  it("preselects the default saved address, or another address when none are saved", () => {
    expect(defaultDeliveryChoice([home, office])).toEqual({ kind: "saved", addressId: "office" });
    expect(defaultDeliveryChoice([home])).toEqual({ kind: "saved", addressId: "home" });
    expect(defaultDeliveryChoice([])).toEqual({ kind: "other" });
  });
});

describe("phone display", () => {
  it("spaces an 8-digit number", () => {
    expect(formatSgPhone("92720034")).toBe("9272 0034");
    expect(formatSgPhone(null)).toBe("");
  });
});
