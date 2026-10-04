import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location("managed_backup", Path(__file__).with_name("backup.py"))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class BackupTests(unittest.TestCase):
    def test_failed_dump_is_rejected_even_if_age_succeeds(self):
        # pg_dump может успеть отдать часть данных и завершиться с ошибкой, age — с 0.
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            age = directory / "age"
            age.write_text("#!/bin/sh\ncat\n")
            age.chmod(0o755)
            env = dict(os.environ, PATH=str(directory) + os.pathsep + os.environ["PATH"])
            with patch.dict(os.environ, env):
                with self.assertRaises(backup.BackupError):
                    backup.encrypted_dump(
                        ["python3", "-c", "import sys; print('x'*200); sys.exit(7)"],
                        directory / "dump.age", ["age1test"], env)

    def test_uploaded_bytes_are_verified_not_only_metadata(self):
        class Client:
            def upload_file(self, *args, **kwargs):
                pass
            def get_object(self, **kwargs):
                return {"Body": io.BytesIO(b"corrupt"), "ContentLength": 7}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "dump.age"
            path.write_bytes(b"correct")
            with self.assertRaises(backup.BackupError):
                backup.upload_verified(Client(), "bucket", "key", path)

    def test_failure_preserves_last_success_metric(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            with patch.object(backup.time, "time", return_value=1234):
                backup.write_metrics(directory, "stage", 1200, True)
            with patch.object(backup.time, "time", return_value=1500):
                backup.write_metrics(directory, "stage", 1490, False)
            text = (directory / "korzina_backup_stage.prom").read_text()
            self.assertIn('timestamp_seconds{environment="stage",kind="dump"} 1234', text)
            self.assertIn('last_run_success{environment="stage",kind="dump"} 0', text)

    def test_manifest_is_not_published_after_partial_upload(self):
        client = Mock()
        config = {"environment": "stage", "bucket": "stage-korzina-pg-dumps",
                  "postgres": {}, "recipients": ["age1test"]}
        def dump(command, target, recipients, env):
            target.write_bytes(b"encrypted")
        with patch.object(backup, "create_s3_client", return_value=client), \
             patch.object(backup, "encrypted_dump", side_effect=dump), \
             patch.object(backup, "upload_verified", side_effect=[{}, backup.BackupError("failed")]):
            with self.assertRaises(backup.BackupError):
                backup.backup(config)
        client.put_object.assert_not_called()

    def test_config_rejects_cross_environment_bucket(self):
        with self.assertRaises(backup.BackupError):
            backup.validate_config({"environment": "stage", "bucket": "prod-korzina-pg-dumps"})

    def test_libpq_settings_do_not_leak_between_environments(self):
        with patch.dict(os.environ, {"PGHOST": "old", "PGSERVICE": "legacy", "PGPASSWORD": "old"}):
            env = backup.postgres_environment({"postgres": {"host": "new", "password": "new"}})
            self.assertEqual(env["PGHOST"], "new")
            self.assertEqual(env["PGPASSWORD"], "new")
            self.assertNotIn("PGSERVICE", env)


if __name__ == "__main__":
    unittest.main()
