CREATE TABLE IF NOT EXISTS ballots (
  poll    TEXT NOT NULL,
  module  TEXT NOT NULL,
  voter   TEXT NOT NULL,
  address TEXT NOT NULL,
  ranking TEXT NOT NULL,
  at      TEXT NOT NULL,
  PRIMARY KEY (poll, module, voter)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ballots_by_address ON ballots (poll, module, address);
