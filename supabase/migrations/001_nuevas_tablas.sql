-- Morasul Cream: migración 001. SOLO AGREGA. No borra ni renombra nada existente.
-- Revisar y aplicar con el MCP de Supabase (apply_migration) en una rama o con respaldo previo.

alter type app_role add value if not exists 'observer';

create table if not exists configuracion (
  clave text primary key,
  valor text not null,
  descripcion text
);
insert into configuracion (clave, valor, descripcion) values
  ('base_caja_principal','80000','Base fija de caja en Principal'),
  ('base_caja_gacha','80000','Base fija de caja en Gacha'),
  ('dias_alerta_vencimiento','8','Avisar lotes que vencen en N días'),
  ('stock_bajo_umbral','5','Stock considerado bajo')
on conflict (clave) do nothing;

create table if not exists gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default ((now() at time zone 'America/Bogota')::date),
  sede text not null check (sede in ('principal','gacha')),
  categoria text not null check (categoria in ('ingredientes','empaques','transporte','servicios','arreglos','otros')),
  concepto text not null,
  monto integer not null check (monto > 0),
  origen text not null default 'efectivo' check (origen in ('efectivo','nequi')),
  foto_path text,
  creado_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now(),
  editado boolean not null default false,
  anulado boolean not null default false,
  motivo_cambio text
);
create table if not exists gasto_cambios (
  id uuid primary key default gen_random_uuid(),
  gasto_id uuid not null references gastos(id),
  tipo text not null check (tipo in ('edicion','anulacion')),
  antes jsonb not null,
  despues jsonb,
  motivo text not null,
  por uuid default auth.uid() references auth.users(id),
  cuando timestamptz not null default now()
);

create table if not exists deudas (
  id uuid primary key default gen_random_uuid(),
  sale_order_id uuid references sales_orders(id),
  sede text not null check (sede in ('principal','gacha')),
  nombre text not null,
  monto integer not null check (monto > 0),
  estado text not null default 'pendiente' check (estado in ('pendiente','pagada')),
  creada_por uuid default auth.uid() references auth.users(id),
  creada_en timestamptz not null default now(),
  pagada_en timestamptz,
  pagada_metodo text check (pagada_metodo in ('efectivo','nequi','llave')),
  pagada_por uuid references auth.users(id)
);

create table if not exists pedidos (
  id uuid primary key default gen_random_uuid(),
  estado text not null default 'pedido' check (estado in ('pedido','despachado','cancelado')),
  pedido_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now(),
  despachado_en timestamptz,
  reception_id uuid references receptions(id)
);
create table if not exists pedido_items (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references pedidos(id) on delete cascade,
  flavor_id uuid not null references flavors(id),
  cantidad integer not null check (cantidad > 0)
);

create table if not exists recaudos (
  id uuid primary key default gen_random_uuid(),
  sede text not null check (sede in ('principal','gacha')),
  desde timestamptz not null,
  hasta timestamptz not null default now(),
  esperado integer not null,
  recogido integer not null,
  base integer not null,
  diferencia integer generated always as (recogido - esperado) stored,
  nota text,
  recogido_por uuid default auth.uid() references auth.users(id)
);

create table if not exists venta_correcciones (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references sales_orders(id),
  motivo text not null,
  antes jsonb not null,
  despues jsonb not null,
  por uuid default auth.uid() references auth.users(id),
  cuando timestamptz not null default now()
);

create table if not exists conteos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default ((now() at time zone 'America/Bogota')::date),
  sede text not null check (sede in ('principal','gacha')),
  hecho_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now()
);
create table if not exists conteo_items (
  id uuid primary key default gen_random_uuid(),
  conteo_id uuid not null references conteos(id) on delete cascade,
  flavor_id uuid not null references flavors(id),
  esperado integer not null,
  contado integer not null,
  nota text
);

create table if not exists alertas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  titulo text not null,
  detalle text,
  para_roles text[] not null default '{}',
  ruta text,
  creada_en timestamptz not null default now()
);
create table if not exists alertas_leidas (
  alerta_id uuid not null references alertas(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id),
  leida_en timestamptz not null default now(),
  primary key (alerta_id, user_id)
);

create table if not exists informes (
  id uuid primary key default gen_random_uuid(),
  periodo_inicio date not null,
  periodo_fin date not null,
  datos jsonb not null,
  pdf_path text,
  generado_en timestamptz not null default now(),
  unique (periodo_inicio, periodo_fin)
);

create sequence if not exists lote_numero_seq start 1;

-- RLS: activar en todas. Las políticas se escriben según design/Roles.dc.html (ver docs/03).
alter table configuracion enable row level security;
alter table gastos enable row level security;
alter table gasto_cambios enable row level security;
alter table deudas enable row level security;
alter table pedidos enable row level security;
alter table pedido_items enable row level security;
alter table recaudos enable row level security;
alter table venta_correcciones enable row level security;
alter table conteos enable row level security;
alter table conteo_items enable row level security;
alter table alertas enable row level security;
alter table alertas_leidas enable row level security;
alter table informes enable row level security;

-- Ejemplos de políticas (completar el resto siguiendo la matriz):
create policy gastos_read on gastos for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
create policy gastos_insert on gastos for insert to authenticated with check (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
create policy gastos_update_admin on gastos for update to authenticated using (has_role(auth.uid(),'admin'));
create policy recaudos_admin on recaudos for all to authenticated using (has_role(auth.uid(),'admin')) with check (has_role(auth.uid(),'admin'));
create policy informes_admin on informes for all to authenticated using (has_role(auth.uid(),'admin')) with check (has_role(auth.uid(),'admin'));
create policy config_read on configuracion for select to authenticated using (true);
create policy config_admin on configuracion for all to authenticated using (has_role(auth.uid(),'admin')) with check (has_role(auth.uid(),'admin'));
