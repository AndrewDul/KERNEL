/**
 * Kto korzysta z którego mebla. Postać rezerwuje mebel, zanim do niego wyruszy, i zwalnia go
 * po zakończeniu albo przerwaniu, więc nikt nie siada na zajętym łóżku ani taborecie.
 */
export class Reservations<User extends string> {
  readonly #users = new Map<string, User>();

  /** Zwraca false, gdy mebel ma już kto inny. Ponowna rezerwacja tej samej osoby się udaje. */
  claim(id: string, user: User): boolean {
    const current = this.#users.get(id);
    if (current !== undefined && current !== user) {
      return false;
    }
    this.#users.set(id, user);
    return true;
  }

  /** Zwalnia mebel, ale tylko wtedy, gdy zajmuje go podana osoba. */
  release(id: string, user: User): void {
    if (this.#users.get(id) === user) {
      this.#users.delete(id);
    }
  }

  /** Zwalnia wszystko, co ta osoba zajęła, na przykład po przerwanej scence. */
  releaseAll(user: User): void {
    for (const [id, owner] of this.#users) {
      if (owner === user) {
        this.#users.delete(id);
      }
    }
  }

  userOf(id: string): User | undefined {
    return this.#users.get(id);
  }
}
