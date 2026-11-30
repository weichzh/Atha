export const shelfOrderTrigger = (page) => page.getByRole("button", { name: /^排序：/u });
export const shelfOrderMenu = (page) => page.getByRole("menu", { name: "书架排序" });
export const shelfOrderItem = (page, name) =>
  shelfOrderMenu(page).getByRole("menuitemradio", { name, exact: true });

export async function chooseShelfOrder(page, field, direction) {
  const trigger = shelfOrderTrigger(page);
  const menu = shelfOrderMenu(page);
  for (const item of [field, direction].filter(Boolean)) {
    await trigger.click();
    await shelfOrderItem(page, item).click();
    await menu.waitFor({ state: "hidden" });
  }
}
