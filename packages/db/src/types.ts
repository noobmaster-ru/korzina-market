import type { Insertable, Selectable, Updateable } from 'kysely';
import type { UserIdentities, Users } from './generated/db.ts';

// Строки таблиц для кода приложений; сами интерфейсы таблиц — в src/generated/db.ts.
export type User = Selectable<Users>;
export type NewUser = Insertable<Users>;
export type UserUpdate = Updateable<Users>;

export type UserIdentity = Selectable<UserIdentities>;
export type NewUserIdentity = Insertable<UserIdentities>;
export type UserIdentityUpdate = Updateable<UserIdentities>;
