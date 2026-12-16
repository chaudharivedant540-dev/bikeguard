create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('app.owner',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create table accounts(id uuid primary key default gen_random_uuid(),email text unique not null,password text,verified boolean default false,verification text,expires timestamptz);
create table sessions(hash text primary key,owner_id uuid references accounts(id) on delete cascade,expires timestamptz default now()+interval '14 days');
create table bicycles (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 name text not null,
 description text,
 frame_number text,
 created_at timestamptz not null default now()
);
alter table bicycles enable row level security;
create table devices (
 id text primary key check(id ~ '^[a-zA-Z0-9_-]{3,64}$'),
 bicycle_id uuid not null references bicycles(id) on delete cascade,
 device_token_hash text,
 armed boolean not null default false,
 desired_armed boolean not null default false,
 battery_voltage double precision,
 battery_percent integer,
 firmware_version text,
 last_seen timestamptz,
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 unique(bicycle_id)
);
alter table devices enable row level security;
create table sensor_readings (
 id bigint generated always as identity primary key,
 device_id text not null references devices(id) on delete cascade,
 recorded_at timestamptz not null default now(),
 accel_x double precision,
 accel_y double precision,
 accel_z double precision,
 gyro_x double precision,
 gyro_y double precision,
 gyro_z double precision,
 vibration_detected boolean not null default false,
 battery_voltage double precision
);
alter table sensor_readings enable row level security;
create index on sensor_readings(device_id, recorded_at desc);
create table gps_locations (
 id bigint generated always as identity primary key,
 device_id text not null references devices(id) on delete cascade,
 recorded_at timestamptz not null default now(),
 latitude double precision,
 longitude double precision,
 altitude double precision,
 speed_kmh double precision,
 hdop double precision,
 satellites integer,
 is_valid boolean not null default false
);
alter table gps_locations enable row level security;
create index on gps_locations(device_id, recorded_at desc);
create table security_events (
 id uuid primary key default gen_random_uuid(),
 device_id text not null references devices(id) on delete cascade,
 client_event_id text,
 event_type text not null check(event_type in ('MOTION_DETECTED','TAMPER_TRIGGERED','GEOFENCE_BREACH','FALL_DETECTED','LOW_BATTERY')),
 severity text not null check(severity in ('low','medium','high','critical')),
 description text,
 latitude double precision,
 longitude double precision,
 acknowledged boolean not null default false,
 acknowledged_at timestamptz,
 created_at timestamptz not null default now(),
 unique (device_id, client_event_id)
);
alter table security_events enable row level security;
create index on security_events(device_id, created_at desc);
create table device_commands (
 id uuid primary key default gen_random_uuid(),
 device_id text not null references devices(id) on delete cascade,
 command_type text not null check(command_type in ('ARM','DISARM','PING','LOCATE_NOW')),
 status text not null default 'pending' check(status in ('pending','acknowledged','executed','superseded')),
 payload jsonb,
 created_at timestamptz not null default now(),
 executed_at timestamptz
);
alter table device_commands enable row level security;
create index on device_commands(device_id, status, created_at desc);
create function owns_bicycle(_bicycle_id uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select from bicycles where id=_bicycle_id and owner_id=auth.uid())$$;
create function owns_device(_device_id text) returns boolean language sql stable security definer set search_path=public as $$select exists(select from devices d join bicycles b on b.id=d.bicycle_id where d.id=_device_id and b.owner_id=auth.uid())$$;
revoke execute on function owns_bicycle(uuid),owns_device(text) from public;
grant execute on function owns_bicycle(uuid),owns_device(text) to authenticated;
create policy own on bicycles to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy own on devices to authenticated using(owns_bicycle(bicycle_id)) with check(owns_bicycle(bicycle_id));
grant select,insert,update,delete on bicycles to authenticated;
grant select(id,bicycle_id,armed,desired_armed,battery_voltage,battery_percent,firmware_version,last_seen,created_at,revoked_at),insert(id,bicycle_id),update(desired_armed),delete on devices to authenticated;
grant select on gps_locations,sensor_readings,security_events,device_commands to authenticated;
grant update(acknowledged,acknowledged_at) on security_events to authenticated;
grant insert(device_id,command_type,payload) on device_commands to authenticated;
create function changed() returns trigger language plpgsql security definer set search_path=public as $$
declare who uuid;
begin
if TG_TABLE_NAME='bicycles' then who=coalesce(NEW.owner_id,OLD.owner_id);
elsif TG_TABLE_NAME='devices' then select owner_id into who from bicycles where id=coalesce(NEW.bicycle_id,OLD.bicycle_id);
else select owner_id into who from bicycles b join devices d on d.bicycle_id=b.id where d.id=coalesce(NEW.device_id,OLD.device_id);
end if;
if who is not null then perform pg_notify('bikeguard',who::text);end if;
return null;end$$;
create trigger change after insert or update or delete on bicycles for each row execute function changed();
create trigger change after insert or update or delete on devices for each row execute function changed();
create policy own on gps_locations to authenticated using(owns_device(device_id)) with check(owns_device(device_id));
create trigger change after insert or update or delete on gps_locations for each row execute function changed();
create policy own on sensor_readings to authenticated using(owns_device(device_id)) with check(owns_device(device_id));
create trigger change after insert or update or delete on sensor_readings for each row execute function changed();
create policy own on security_events to authenticated using(owns_device(device_id)) with check(owns_device(device_id));
create trigger change after insert or update or delete on security_events for each row execute function changed();
create policy own on device_commands to authenticated using(owns_device(device_id)) with check(owns_device(device_id));
create trigger change after insert or update or delete on device_commands for each row execute function changed();
