"""Dry-run tests for the action executor (no real system changes)."""

import pytest

from sidecar.executor import ActionResult, Executor


@pytest.fixture
def exec_dry() -> Executor:
    return Executor(dry_run=True)


def test_click_dry_run(exec_dry: Executor):
    result = exec_dry.click(100, 200, "left")
    assert result.ok is True
    assert result.action == "click(100,200,left)"
    assert "dry-run" in result.detail
    assert len(exec_dry.history()) == 1


def test_type_dry_run(exec_dry: Executor):
    result = exec_dry.type_text("hello world")
    assert result.ok is True
    assert result.action == "type(11 chars)"
    assert "dry-run" in result.detail


def test_hotkey_dry_run(exec_dry: Executor):
    result = exec_dry.hotkey("ctrl", "c")
    assert result.ok is True
    assert result.action == "hotkey(ctrl+c)"
    assert "dry-run" in result.detail


def test_launch_app_dry_run(exec_dry: Executor):
    result = exec_dry.launch_app("firefox")
    assert result.ok is True
    assert result.action == "launch_app(firefox)"
    assert "dry-run" in result.detail


def test_read_file_dry_run(exec_dry: Executor):
    result = exec_dry.read_file("/home/user/test.txt")
    assert result.ok is True
    assert result.action == "read_file(/home/user/test.txt)"
    assert "dry-run" in result.detail


def test_write_file_dry_run(exec_dry: Executor):
    result = exec_dry.write_file("/tmp/test.txt", "content")
    assert result.ok is True
    assert result.action == "write_file(/tmp/test.txt)"
    assert "dry-run" in result.detail


def test_delete_file_dry_run(exec_dry: Executor):
    result = exec_dry.delete_file("/tmp/test.txt")
    assert result.ok is True
    assert result.action == "delete_file(/tmp/test.txt)"
    assert "dry-run" in result.detail


def test_history_accumulates(exec_dry: Executor):
    exec_dry.click(1, 2)
    exec_dry.type_text("x")
    assert len(exec_dry.history()) == 2
    assert exec_dry.history()[0].action == "click(1,2,left)"
    assert exec_dry.history()[1].action == "type(1 chars)"


def test_run_command_dry_run(exec_dry: Executor):
    result = exec_dry.run_command("ls -la")
    assert result.ok is True
    assert result.action.startswith("run_command(")
    assert "dry-run" in result.detail
